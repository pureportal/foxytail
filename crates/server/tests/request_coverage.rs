use futures_util::FutureExt;
use media_server::{
    acquisition_import,
    auth::{self, AccountInput},
    config::Config,
    jobs,
    metadata::providers::{Reference, decode},
    security,
};
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and actual FFmpeg-generated episode media"]
async fn episode_coverage_requires_verified_files_and_manifest_bound_review() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("coverage_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    let state = media_server::connect(config, true).await.unwrap();
    let account = auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "admin".into(),
            password: "Coverage test password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let outcome =
        std::panic::AssertUnwindSafe(verify_episode_imports(&state, profile, directory.path()))
            .catch_unwind()
            .await;

    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}

async fn verify_episode_imports(
    state: &media_server::AppState,
    profile: Uuid,
    root: &std::path::Path,
) {
    let incoming = root.join("incoming");
    let destination = root.join("series");
    tokio::fs::create_dir_all(&incoming).await.unwrap();
    tokio::fs::create_dir_all(&destination).await.unwrap();
    let incoming = jobs::safe_path(root, &incoming).await.unwrap();
    let destination = jobs::safe_path(root, &destination).await.unwrap();

    let library = Uuid::new_v4();
    sqlx::query(
        "WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Series') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'series',$2,'series/tv',$2 FROM library",
    )
    .bind(library)
    .bind(destination.to_string_lossy().as_ref())
    .execute(&state.db)
    .await
    .unwrap();
    let integration = Uuid::new_v4();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'sabnzbd','Coverage downloads','http://127.0.0.1:9',$2,$3)").bind(integration).bind(security::encrypt("test-key",&state.config.master_key).unwrap()).bind(json!({ "download_path":{ "remote_root":"/downloads","local_root":incoming} } )).execute(&state.db).await.unwrap();

    let request = Uuid::new_v4();
    let patch = decode(
        "tmdb",
        &Reference {
            entity: "tv".into(),
            id: "42".into(),
            locale: "en".into(),
        },
        json!({ "id":42,"adult":false,"name":"Series"} ),
        media_server::metadata::providers::ContentScope::General,
    )
    .unwrap();

    sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,'series','Series','validating',$3,$4)").bind(request).bind(profile).bind(json!({ "type":"season","season":1} )).bind(json!(patch)).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)")
        .bind(request)
        .bind(profile)
        .execute(&state.db)
        .await
        .unwrap();

    for episode in [1, 2] {
        sqlx::query("INSERT INTO request_episodes(request_id,season,episode,provider_id,title) VALUES($1,1,$2,$3,$4)").bind(request).bind(episode).bind(format!("420{episode}")).bind(format!("Episode {episode}")).execute(&state.db).await.unwrap();
    }

    let mut originals = Vec::new();

    for episode in [1, 2] {
        let acquisition = Uuid::new_v4();
        let folder = format!("foxytail-{acquisition}");
        let source = incoming.join(&folder);
        tokio::fs::create_dir(&source).await.unwrap();
        let file = source.join(format!("S01E0{episode}.mp4"));
        assert!(
            tokio::process::Command::new(&state.config.ffmpeg)
                .args([
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-y",
                    "-f",
                    "lavfi",
                    "-i",
                    "testsrc2=size=160x90:rate=10:duration=1",
                    "-c:v",
                    "libx264",
                    "-threads",
                    "1",
                    "-pix_fmt",
                    "yuv420p"
                ])
                .arg(&file)
                .status()
                .await
                .unwrap()
                .success()
        );

        tokio::fs::write(file.with_extension("nfo"),format!("<episodedetails><title>Episode {episode}</title><season>1</season><episode>{episode}</episode><uniqueid type='tmdb'>420{episode}</uniqueid></episodedetails>")).await.unwrap();
        originals.push((file.clone(), jobs::fingerprint(&file).await.unwrap()));

        sqlx::query("UPDATE requests SET status='validating' WHERE id=$1")
            .bind(request)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status,source_directory,library_id) VALUES($1,$2,$3,$4,$5,'validating',$6,$7)").bind(acquisition).bind(request).bind(integration).bind(format!("release-{episode}")).bind(Uuid::new_v4().to_string()).bind(format!("/downloads/{folder}")).bind(library).execute(&state.db).await.unwrap();

        acquisition_import::run(state, acquisition).await.unwrap();
        let (status, reason): (String, String) =
            sqlx::query_as("SELECT status,reason FROM requests WHERE id=$1")
                .bind(request)
                .fetch_one(&state.db)
                .await
                .unwrap();
        assert_eq!(
            status,
            if episode == 1 {
                "monitoring"
            } else {
                "available"
            }
        );
        assert_eq!(
            reason,
            if episode == 1 {
                "episodes_pending"
            } else {
                "import_completed"
            }
        );
        let coverage:(i64,i64)=sqlx::query_as("SELECT count(DISTINCT e.id),count(DISTINCT e.id) FILTER(WHERE EXISTS(SELECT 1 FROM tv_episode_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.episode_id=e.id AND f.available)) FROM tv_episodes e WHERE e.library_id=$1 AND EXISTS(SELECT 1 FROM tv_episode_expectations x WHERE x.episode_id=e.id)").bind(library).fetch_one(&state.db).await.unwrap();
        assert_eq!(coverage, (2, i64::from(episode)));
    }

    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM request_episode_items WHERE request_id=$1"
        )
        .bind(request)
        .fetch_one(&state.db)
        .await
        .unwrap(),
        2
    );

    let published:Vec<Value>=sqlx::query_scalar("SELECT i.external_ids FROM request_episode_items e JOIN items i ON i.id=e.item_id WHERE e.request_id=$1 ORDER BY e.episode").bind(request).fetch_all(&state.db).await.unwrap();

    assert_eq!(published[0]["tmdb:tv"]["id"], "42");
    assert_eq!(published[0]["tmdb:episode"]["id"], "4201");
    assert_eq!(published[1]["tmdb:episode"]["id"], "4202");

    for (file, hash) in &originals {
        assert_eq!(jobs::fingerprint(file).await.unwrap(), *hash);
    }

    let request = Uuid::new_v4();
    sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,'series','Unidentified episode','validating',$3,$4)").bind(request).bind(profile).bind(json!({ "type":"title"} )).bind(json!(patch)).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)")
        .bind(request)
        .bind(profile)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO request_episodes(request_id,season,episode,provider_id) VALUES($1,1,1,'4201')",
    )
    .bind(request)
    .execute(&state.db)
    .await
    .unwrap();

    let acquisition = Uuid::new_v4();
    let source = incoming.join(format!("foxytail-{acquisition}"));
    let review_download = Uuid::new_v4();
    tokio::fs::create_dir(&source).await.unwrap();
    tokio::fs::copy(&originals[0].0, source.join("unidentified.mp4"))
        .await
        .unwrap();
    sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status,source_directory,library_id) VALUES($1,$2,$3,'unidentified',$4,'validating',$5,$6)").bind(acquisition).bind(request).bind(integration).bind(review_download.to_string()).bind(format!("/downloads/foxytail-{acquisition}")).bind(library).execute(&state.db).await.unwrap();
    assert!(acquisition_import::run(state, acquisition).await.is_err());
    let reason: String = sqlx::query_scalar("SELECT reason FROM requests WHERE id=$1")
        .bind(request)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(reason, "import_identity_review");

    let login = auth::login(
        axum::extract::State(state.clone()),
        axum::http::HeaderMap::new(),
        axum::Json(
            serde_json::from_value(
                json!({ "username":"admin","password":"Coverage test password"} ),
            )
            .unwrap(),
        ),
    )
    .await
    .unwrap();

    let mut headers = axum::http::HeaderMap::new();
    headers.insert("cookie", login.headers()["set-cookie"].clone());

    let axum::Json(review) = acquisition_import::review::inspect(
        axum::extract::State(state.clone()),
        headers,
        axum::extract::Path(review_download),
    )
    .await
    .unwrap();

    assert_eq!(review.episodes.len(), 1);
    assert!(matches!(
        review.episode_numbering,
        Some(acquisition_import::review::EpisodeNumbering::Season)
    ));
    assert_eq!(review.files[0].path, "unidentified.mp4");

    let manifest: Value =
        sqlx::query_scalar("SELECT details->'import_manifest' FROM acquisitions WHERE id=$1")
            .bind(acquisition)
            .fetch_one(&state.db)
            .await
            .unwrap();
    let hash = security::digest(&json!({"manifest":manifest,"revision":0}).to_string());
    sqlx::query("UPDATE acquisitions SET details=details || jsonb_build_object('import_confirmation',$2),status='validating' WHERE id=$1").bind(acquisition).bind(json!({ "manifest_hash":hash,"identity_confirmed":true,"files":[{ "file_index":0,"season":1,"episodes":[1]} ]} )).execute(&state.db).await.unwrap();
    sqlx::query("UPDATE requests SET status='validating' WHERE id=$1")
        .bind(request)
        .execute(&state.db)
        .await
        .unwrap();
    acquisition_import::run(state, acquisition).await.unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, String>("SELECT status FROM requests WHERE id=$1")
            .bind(request)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        "available"
    );

    assert_eq!(
        jobs::fingerprint(&source.join("unidentified.mp4"))
            .await
            .unwrap(),
        originals[0].1
    );
    let conflicting_request = Uuid::new_v4();
    sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) SELECT $1,profile_id,kind,'Conflicting episode','validating',scope,source_metadata FROM requests WHERE id=$2")
            .bind(conflicting_request).bind(request).execute(&state.db).await.unwrap();
    sqlx::query(
        "INSERT INTO request_episodes(request_id,season,episode,provider_id) VALUES($1,1,1,'4201')",
    )
    .bind(conflicting_request)
    .execute(&state.db)
    .await
    .unwrap();
    let conflicting_acquisition = Uuid::new_v4();
    let folder = format!("foxytail-{conflicting_acquisition}");
    let source = incoming.join(&folder);
    tokio::fs::create_dir(&source).await.unwrap();
    tokio::fs::copy(&originals[0].0, source.join("conflicting.mp4"))
        .await
        .unwrap();
    tokio::fs::write(source.join("conflicting.nfo"),"<episodedetails><season>1</season><episode>1</episode><uniqueid type='tmdb'>4202</uniqueid></episodedetails>").await.unwrap();
    sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status,source_directory,library_id) VALUES($1,$2,$3,'conflicting',$4,'validating',$5,$6)")
            .bind(conflicting_acquisition).bind(conflicting_request).bind(integration).bind(Uuid::new_v4().to_string()).bind(format!("/downloads/{folder}")).bind(library).execute(&state.db).await.unwrap();
    assert!(
        acquisition_import::run(state, conflicting_acquisition)
            .await
            .is_err()
    );
    let manifest: Value =
        sqlx::query_scalar("SELECT details->'import_manifest' FROM acquisitions WHERE id=$1")
            .bind(conflicting_acquisition)
            .fetch_one(&state.db)
            .await
            .unwrap();
    let hash = security::digest(&json!({"manifest":manifest,"revision":0}).to_string());
    sqlx::query("UPDATE acquisitions SET status='validating',details=details || jsonb_build_object('import_confirmation',$2) WHERE id=$1")
            .bind(conflicting_acquisition).bind(json!({"manifest_hash":hash,"identity_confirmed":true,"files":[{"file_index":0,"season":1,"episodes":[1]}]})).execute(&state.db).await.unwrap();
    sqlx::query("UPDATE requests SET status='validating' WHERE id=$1")
        .bind(conflicting_request)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(
        acquisition_import::run(state, conflicting_acquisition)
            .await
            .is_err()
    );
    assert_eq!(
        sqlx::query_scalar::<_, String>("SELECT reason FROM requests WHERE id=$1")
            .bind(conflicting_request)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        "import_identity_mismatch"
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM request_items WHERE request_id=$1")
            .bind(conflicting_request)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        0
    );
    assert_eq!(
        jobs::fingerprint(&source.join("conflicting.mp4"))
            .await
            .unwrap(),
        originals[0].1
    );
}
