use media_server::{AppState, security};
use std::time::Duration;

pub async fn start(state: &AppState) -> tokio::task::JoinHandle<anyhow::Result<()>> {
    sqlx::query("UPDATE downloader_settings SET host='127.0.0.1',port=1,username='fixture',encrypted_password=$1,tls=false,revision=revision+1")
        .bind(security::encrypt("fixture", &state.config.master_key).unwrap())
        .execute(&state.db)
        .await
        .unwrap();
    let host = state.clone();
    let running = tokio::spawn(async move { media_server::downloader::run(&host).await });
    tokio::time::timeout(Duration::from_secs(30), async {
        loop {
            let settled: bool = sqlx::query_scalar(
                "SELECT state NOT IN ('unconfigured','connecting') FROM downloader_settings",
            )
            .fetch_one(&state.db)
            .await
            .unwrap();
            if settled {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    })
    .await
    .expect("The downloader never started");
    running
}
