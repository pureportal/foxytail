#[path = "support/server.rs"]
mod server;
#[path = "support/playback_cache.rs"]
#[allow(dead_code)]
mod support;

use media_server::jobs;
use serde_json::{Value, json};
use support::{encoded, remux, run_case, serve};
use tokio::io::{AsyncSeekExt, AsyncWriteExt};

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and real FFmpeg in isolated storage"]
async fn a_running_server_rejects_changed_encoder_bytes_with_restored_size_and_timestamps() {
    run_case(|fixture| async move {
        let binary = fixture.root.path().join(if cfg!(windows) {
            "runtime-encoder.exe"
        } else {
            "runtime-encoder"
        });
        tokio::fs::copy(&fixture.state.config.ffmpeg, &binary)
            .await
            .unwrap();
        let mut file = tokio::fs::OpenOptions::new()
            .append(true)
            .open(&binary)
            .await
            .unwrap();
        file.write_all(b"Foxytail encoder identity fixture")
            .await
            .unwrap();
        drop(file);
        let mut config = (*fixture.state.config).clone();
        config.ffmpeg = binary.to_str().unwrap().into();
        let state = media_server::connect(config, false).await.unwrap();
        let (state, origin, _server) = serve(state).await;
        let create = |mut body: Value| {
            body["item_id"] = json!(fixture.item);
            fixture
                .client
                .post(format!("{origin}/api/v1/playback/sessions"))
                .bearer_auth(&fixture.token)
                .json(&body)
                .send()
        };
        let ready = create(remux()).await.unwrap();
        assert_eq!(ready.status(), 200);
        let ready: Value = ready.json().await.unwrap();
        assert!(
            jobs::run_one(&state, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let pending = create(encoded(160, 90)).await.unwrap();
        assert_eq!(pending.status(), 200);
        let pending: Value = pending.json().await.unwrap();
        let metadata = std::fs::metadata(&binary).unwrap();
        let modified = metadata.modified().unwrap();
        let mut file = tokio::fs::OpenOptions::new()
            .write(true)
            .open(&binary)
            .await
            .unwrap();
        file.seek(std::io::SeekFrom::End(-1)).await.unwrap();
        file.write_all(b"X").await.unwrap();
        drop(file);
        std::fs::File::options()
            .write(true)
            .open(&binary)
            .unwrap()
            .set_times(std::fs::FileTimes::new().set_modified(modified))
            .unwrap();
        assert_eq!(std::fs::metadata(&binary).unwrap().len(), metadata.len());
        let blocked = create(remux()).await.unwrap();
        assert_eq!(blocked.status(), 503);
        assert_eq!(
            blocked.json::<Value>().await.unwrap()["error"],
            "encoder_unavailable"
        );
        assert!(
            jobs::run_one(&state, jobs::Workload::Playback)
                .await
                .unwrap()
        );
        let failed = fixture
            .client
            .get(pending["media_url"].as_str().unwrap())
            .send()
            .await
            .unwrap();
        assert_eq!(failed.status(), 422);
        assert_eq!(
            failed.json::<Value>().await.unwrap()["error"],
            "encoder_version_mismatch"
        );
        assert_eq!(
            fixture
                .client
                .get(ready["media_url"].as_str().unwrap())
                .send()
                .await
                .unwrap()
                .status(),
            200
        );
        state.db.close().await;
    })
    .await;
}
