use media_server::AppState;
use std::{future::IntoFuture, sync::Arc};

pub(crate) struct ApiTask(tokio::task::JoinHandle<()>);
impl Drop for ApiTask {
    fn drop(&mut self) {
        self.0.abort();
    }
}

pub(crate) async fn serve(mut state: AppState) -> (AppState, String, ApiTask) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    let mut config = (*state.config).clone();
    config.public_url = Some(origin.parse().unwrap());
    state.auth = media_server::auth::identity_provider::build(&config, state.db.clone()).unwrap();
    state.config = Arc::new(config);
    let service = media_server::router(state.clone()).unwrap();
    let task = tokio::spawn(async move {
        axum::serve(listener, service).into_future().await.unwrap();
    });
    (state, origin, ApiTask(task))
}
