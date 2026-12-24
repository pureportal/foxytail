#[path = "support/server.rs"]
mod server;
#[path = "support/playback_cache.rs"]
mod support;
use media_server::{jobs, playback::cache};
use reqwest::Method;
use serde_json::{Value, json};
use std::sync::Arc;
use support::{encoded, remux, run_case, serve};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn shared_output_reuses_bytes_preserves_active_sessions_and_repairs_cache_loss() {
    run_case(|fixture| async move {
        let original = jobs::fingerprint(&fixture.movie).await.unwrap();
        let first = fixture.create(remux(), &fixture.token).await;
        let second = fixture.create(remux(), &fixture.second).await;
        assert_eq!(
            fixture.artifact(&first).await.0,
            fixture.artifact(&second).await.0
        );
        let pending: i64 = sqlx::query_scalar("SELECT count(*) FROM jobs WHERE kind='transcode'")
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        assert_eq!(pending, 1);
        assert_eq!(
            fixture
                .call(
                    Method::DELETE,
                    &format!(
                        "/api/v1/playback-sessions/{}",
                        first["sessionId"].as_str().unwrap()
                    ),
                    Value::Null,
                    &fixture.token
                )
                .await
                .status(),
            204
        );
        assert!(
            jobs::run_one(&fixture.state, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        assert_eq!(
            fixture
                .client
                .get(first["mediaUrl"].as_str().unwrap())
                .send()
                .await
                .unwrap()
                .status(),
            404
        );
        let response = fixture
            .client
            .get(second["mediaUrl"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 200);
        assert_eq!(response.headers()["cache-control"], "private, no-store");
        let manifest = response.text().await.unwrap();
        assert!(manifest.contains("#EXT-X-ENDLIST"));
        let warm = fixture.create(remux(), &fixture.second).await;
        let warm_artifact = fixture.artifact(&warm).await;
        assert_eq!(warm_artifact, fixture.artifact(&second).await);
        assert!(
            !jobs::run_one(&fixture.state, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let initial_url = warm["mediaUrl"]
            .as_str()
            .unwrap()
            .replace("index.m3u8", "init.mp4");
        let initialization = fixture.client.get(&initial_url).send().await.unwrap();
        assert_eq!(initialization.status(), 200);
        let initial_bytes = initialization.bytes().await.unwrap();
        let range = fixture
            .client
            .get(&initial_url)
            .header("Range", "bytes=0-15")
            .send()
            .await
            .unwrap();
        assert_eq!(range.status(), 206);
        assert_eq!(range.bytes().await.unwrap(), initial_bytes[..16]);
        let copy = fixture.movie.with_file_name("Copy.mkv");
        tokio::fs::copy(&fixture.movie, &copy).await.unwrap();
        jobs::scan_library(&fixture.state, fixture.library)
            .await
            .unwrap();
        let copied_item: Uuid = sqlx::query_scalar("SELECT item_id FROM media_files WHERE path=$1")
            .bind(
                jobs::safe_path(fixture.root.path(), &copy)
                    .await
                    .unwrap()
                    .to_str()
                    .unwrap(),
            )
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        let mut body = remux();
        body["itemId"] = json!(copied_item);
        let copied: Value = fixture
            .call(
                Method::POST,
                "/api/v1/playback-sessions",
                body,
                &fixture.second,
            )
            .await
            .json()
            .await
            .unwrap();
        assert_eq!(fixture.artifact(&copied).await, warm_artifact);
        let different = fixture.create(encoded(160, 90), &fixture.second).await;
        assert_ne!(fixture.artifact(&different).await.0, warm_artifact.0);
        assert!(
            jobs::run_one(&fixture.state, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let different_artifact = fixture.artifact(&different).await;
        let mut cache_only = fixture.state.clone();
        let mut configuration = (*cache_only.config).clone();
        configuration.cpu_transcode = false;
        cache_only.config = Arc::new(configuration);
        let (_, cache_origin, _cache_server) = serve(cache_only).await;
        let mut cached_body = encoded(160, 90);
        cached_body["itemId"] = json!(fixture.item);
        let cached = fixture
            .client
            .post(format!("{cache_origin}/api/v1/playback-sessions"))
            .bearer_auth(&fixture.second)
            .json(&cached_body)
            .send()
            .await
            .unwrap();
        assert_eq!(cached.status(), 200);
        let cached: Value = cached.json().await.unwrap();
        assert_eq!(fixture.artifact(&cached).await.0, different_artifact.0);
        assert_eq!(
            fixture
                .client
                .get(cached["mediaUrl"].as_str().unwrap())
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        let mut cold_body = encoded(80, 46);
        cold_body["itemId"] = json!(fixture.item);
        let cold = fixture
            .client
            .post(format!("{cache_origin}/api/v1/playback-sessions"))
            .bearer_auth(&fixture.second)
            .json(&cold_body)
            .send()
            .await
            .unwrap();
        assert_eq!(cold.status(), 503);
        assert_eq!(
            cold.json::<Value>().await.unwrap()["reason"],
            "transcoding_disabled"
        );
        assert_eq!(
            fixture
                .call(
                    Method::DELETE,
                    &format!(
                        "/api/v1/playback-sessions/{}",
                        cached["sessionId"].as_str().unwrap()
                    ),
                    Value::Null,
                    &fixture.second
                )
                .await
                .status(),
            204
        );
        let used: i64 = sqlx::query_scalar("SELECT sum(bytes)::bigint FROM playback_artifacts")
            .fetch_one(&fixture.state.db)
            .await
            .unwrap();
        let mut limited = fixture.state.clone();
        let mut config = (*limited.config).clone();
        config.cache.max_bytes = (used + different_artifact.2 - 1) as u64;
        limited.config = Arc::new(config);
        let (limited, origin, _server) = serve(limited).await;
        let mut body = encoded(80, 46);
        body["itemId"] = json!(fixture.item);
        let create = || {
            fixture
                .client
                .post(format!("{origin}/api/v1/playback-sessions"))
                .bearer_auth(&fixture.second)
                .json(&body)
                .send()
        };
        let blocked = create().await.unwrap();
        assert_eq!(blocked.status(), 503);
        assert_eq!(
            blocked.json::<Value>().await.unwrap()["reason"],
            "playback_cache_full"
        );
        assert!(fixture.directory(warm_artifact).exists());
        assert!(fixture.directory(different_artifact).exists());
        assert_eq!(
            fixture
                .call(
                    Method::DELETE,
                    &format!(
                        "/api/v1/playback-sessions/{}",
                        different["sessionId"].as_str().unwrap()
                    ),
                    Value::Null,
                    &fixture.second
                )
                .await
                .status(),
            204
        );
        let maintenance = async {
            loop {
                tokio::time::sleep(std::time::Duration::from_millis(100)).await;
                cache::maintain(&limited).await.unwrap();
            }
        };
        let accepted = tokio::select! {
            response = create() => response.unwrap(),
            () = maintenance => unreachable!(),
        };
        assert_eq!(accepted.status(), 200);
        assert!(!fixture.directory(different_artifact).exists());
        assert!(fixture.directory(warm_artifact).exists());
        let accepted: Value = accepted.json().await.unwrap();
        assert!(
            jobs::run_one(&limited, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        sqlx::query("UPDATE playback_artifacts SET accessed_at=now()-interval '2 days'")
            .execute(&fixture.state.db)
            .await
            .unwrap();
        cache::maintain(&limited).await.unwrap();
        assert!(fixture.directory(warm_artifact).exists());
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE artifact_id=$1")
            .bind(warm_artifact.0)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        cache::maintain(&limited).await.unwrap();
        assert!(!fixture.directory(warm_artifact).exists());
        let accepted_artifact = fixture.artifact(&accepted).await;
        let initialization = fixture.directory(accepted_artifact).join("init.mp4");
        let mut corrupted = tokio::fs::read(&initialization).await.unwrap();
        let before = std::fs::metadata(&initialization)
            .unwrap()
            .modified()
            .unwrap();
        corrupted[0] ^= 1;
        tokio::fs::write(&initialization, &corrupted).await.unwrap();
        std::fs::File::options()
            .write(true)
            .open(&initialization)
            .unwrap()
            .set_times(std::fs::FileTimes::new().set_modified(before))
            .unwrap();
        let repaired_url = accepted["mediaUrl"]
            .as_str()
            .unwrap()
            .replace("index.m3u8", "init.mp4");
        assert_eq!(
            fixture
                .client
                .head(&repaired_url)
                .send()
                .await
                .unwrap()
                .status(),
            503
        );
        tokio::fs::write(&initialization, []).await.unwrap();
        sqlx::query("UPDATE playback_artifacts SET state='building' WHERE id=$1")
            .bind(accepted_artifact.0)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        assert_eq!(
            fixture
                .client
                .head(&repaired_url)
                .send()
                .await
                .unwrap()
                .status(),
            503
        );
        tokio::fs::remove_file(fixture.directory(accepted_artifact).join("index.m3u8"))
            .await
            .unwrap();
        corrupted[0] ^= 1;
        tokio::fs::write(&initialization, &corrupted).await.unwrap();
        assert_eq!(
            fixture
                .client
                .head(&repaired_url)
                .send()
                .await
                .unwrap()
                .status(),
            503
        );
        corrupted[0] ^= 1;
        assert!(
            jobs::run_one(&limited, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let repaired = fixture.client.get(&repaired_url).send().await.unwrap();
        assert_eq!(repaired.status(), 200);
        assert_ne!(repaired.bytes().await.unwrap().as_ref(), corrupted);
        assert_ne!(fixture.artifact(&accepted).await.1, accepted_artifact.1);
        assert_eq!(jobs::fingerprint(&fixture.movie).await.unwrap(), original);
        assert_eq!(jobs::fingerprint(&copy).await.unwrap(), original);
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn unverifiable_encoder_keeps_preparation_pending_for_its_retry() {
    run_case(|fixture| async move {
        let session = fixture.create(remux(), &fixture.token).await;
        let mut config = (*fixture.state.config).clone();
        config.ffmpeg = fixture
            .root
            .path()
            .join(if cfg!(windows) {
                "missing-encoder.exe"
            } else {
                "missing-encoder"
            })
            .to_str()
            .unwrap()
            .into();
        let unverifiable = media_server::connect(config, false).await.unwrap();
        assert!(
            jobs::run_one(&unverifiable, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let pending = fixture
            .client
            .get(session["mediaUrl"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(pending.status(), 503);
        assert_eq!(
            pending.json::<Value>().await.unwrap()["error"],
            "media_preparing"
        );
        sqlx::query("UPDATE jobs SET available_at=now() WHERE kind='transcode'")
            .execute(&fixture.state.db)
            .await
            .unwrap();
        assert!(
            jobs::run_one(&fixture.state, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let prepared = fixture
            .client
            .get(session["mediaUrl"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(prepared.status(), 200);
    })
    .await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn cache_requires_the_same_encoder_and_rejects_storage_overlap_before_cleanup() {
    run_case(|fixture| async move {
        let original = jobs::fingerprint(&fixture.movie).await.unwrap();
        let session = fixture.create(encoded(160, 90), &fixture.token).await;
        let mut disabled = fixture.state.clone();
        let mut config = (*disabled.config).clone();
        config.cpu_transcode = false;
        disabled.config = Arc::new(config);
        assert!(
            jobs::run_one(&disabled, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let rejected = fixture
            .client
            .get(session["mediaUrl"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(rejected.status(), 422);
        assert_eq!(
            rejected.json::<Value>().await.unwrap()["reason"],
            "transcoding_disabled"
        );
        sqlx::query("UPDATE jobs SET available_at=now() WHERE kind='transcode'")
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let mut wrong_profile = fixture.state.clone();
        let mut config = (*wrong_profile.config).clone();
        config.encoder = Some("h264_nvenc".into());
        wrong_profile.config = Arc::new(config);
        assert!(
            jobs::run_one(&wrong_profile, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let rejected = fixture
            .client
            .get(session["mediaUrl"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(rejected.status(), 422);
        assert_eq!(
            rejected.json::<Value>().await.unwrap()["reason"],
            "encoder_version_mismatch"
        );
        sqlx::query("UPDATE jobs SET available_at=now() WHERE kind='transcode'")
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let copied_encoder = fixture.root.path().join(if cfg!(windows) {
            "different-encoder.exe"
        } else {
            "different-encoder"
        });
        tokio::fs::copy(&fixture.state.config.ffmpeg, &copied_encoder)
            .await
            .unwrap();
        use tokio::io::AsyncWriteExt;
        let mut encoder = tokio::fs::OpenOptions::new()
            .append(true)
            .open(&copied_encoder)
            .await
            .unwrap();
        encoder
            .write_all(b"Foxytail cache identity test")
            .await
            .unwrap();
        drop(encoder);
        let mut config = (*fixture.state.config).clone();
        config.ffmpeg = copied_encoder.to_str().unwrap().into();
        let mismatched = media_server::connect(config, false).await.unwrap();
        assert!(
            jobs::run_one(&mismatched, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let failed = fixture
            .client
            .get(session["mediaUrl"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(failed.status(), 422);
        assert_eq!(
            failed.json::<Value>().await.unwrap()["reason"],
            "encoder_version_mismatch"
        );
        let pending = fixture.artifact(&session).await;
        let mut limited = fixture.state.clone();
        let mut config = (*limited.config).clone();
        config.cache.max_bytes = 1_048_576;
        limited.config = Arc::new(config);
        sqlx::query("UPDATE jobs SET available_at=now() WHERE kind='transcode'")
            .execute(&fixture.state.db)
            .await
            .unwrap();
        assert!(
            jobs::run_one(&limited, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        assert!(!fixture.directory(pending).exists());
        let rejected = fixture
            .client
            .get(session["mediaUrl"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(rejected.status(), 422);
        assert_eq!(
            rejected.json::<Value>().await.unwrap()["reason"],
            "playback_cache_full"
        );
        let retry = fixture.create(encoded(160, 90), &fixture.second).await;
        assert_eq!(
            fixture.artifact(&retry).await.0,
            fixture.artifact(&session).await.0
        );
        assert!(
            jobs::run_one(&fixture.state, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        assert_eq!(
            fixture
                .client
                .get(retry["mediaUrl"].as_str().unwrap())
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        let cache_root = fixture.root.path().join("cache");
        let rejected = fixture
            .call(
                Method::POST,
                "/api/v1/libraries",
                json!({"name":"Invalid cache root","roots":[{"folder":cache_root}]}),
                &fixture.token,
            )
            .await;
        assert_eq!(rejected.status(), 409);
        assert_eq!(
            rejected.json::<Value>().await.unwrap()["reason"],
            "reserved_storage_root"
        );
        sqlx::query("UPDATE library_folders SET path=$2 WHERE library_id=$1")
            .bind(fixture.library)
            .bind(cache_root.to_str().unwrap())
            .execute(&fixture.state.db)
            .await
            .unwrap();
        assert!(cache::maintain(&fixture.state).await.is_err());
        assert!(fixture.directory(fixture.artifact(&retry).await).exists());
        assert_eq!(jobs::fingerprint(&fixture.movie).await.unwrap(), original);
        sqlx::query("UPDATE library_folders SET path=$2 WHERE library_id=$1")
            .bind(fixture.library)
            .bind(
                jobs::safe_path(fixture.root.path(), fixture.movie.parent().unwrap())
                    .await
                    .unwrap()
                    .to_str()
                    .unwrap(),
            )
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let artifact = fixture.artifact(&retry).await;
        sqlx::query("UPDATE playback_sessions SET cancelled=true WHERE artifact_id=$1")
            .bind(artifact.0)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        sqlx::query("UPDATE playback_artifacts SET state='building' WHERE id=$1")
            .bind(artifact.0)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let garbage = Uuid::new_v4();
        let old = cache_root.join(garbage.to_string());
        tokio::fs::create_dir(&old).await.unwrap();
        tokio::fs::write(old.join("unfinished.tmp"), b"unfinished")
            .await
            .unwrap();
        sqlx::query("INSERT INTO playback_cache_garbage(directory) VALUES($1)")
            .bind(garbage)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let orphan = cache_root
            .join(fixture.state.server_id.to_string())
            .join(Uuid::new_v4().to_string());
        tokio::fs::create_dir(&orphan).await.unwrap();
        tokio::fs::write(orphan.join("unfinished.tmp"), b"unfinished")
            .await
            .unwrap();
        cache::maintain(&fixture.state).await.unwrap();
        assert!(!old.exists());
        assert!(!orphan.exists());
        assert!(!fixture.directory(artifact).exists());
        #[cfg(unix)]
        {
            let outside = fixture.root.path().join("outside");
            tokio::fs::create_dir(&outside).await.unwrap();
            let sentinel = outside.join("keep");
            tokio::fs::write(&sentinel, b"keep").await.unwrap();
            let link = cache_root
                .join(fixture.state.server_id.to_string())
                .join(Uuid::new_v4().to_string());
            std::os::unix::fs::symlink(&outside, &link).unwrap();
            assert!(cache::maintain(&fixture.state).await.is_err());
            assert_eq!(tokio::fs::read(&sentinel).await.unwrap(), b"keep");
            tokio::fs::remove_file(link).await.unwrap();
        }
        assert_eq!(jobs::fingerprint(&fixture.movie).await.unwrap(), original);
        mismatched.db.close().await;
    })
    .await;
}
