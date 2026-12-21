#[path = "support/pairing.rs"]
#[allow(dead_code)]
mod fixture;

use axum::{Router, http::HeaderMap, routing::post};
use fixture::{Fixture, response_json};
use futures_util::FutureExt;
use pureportal_api::webhooks::verify_webhook;
use reqwest::Method;
use serde_json::{Value, json};
use std::{future::IntoFuture, time::Duration};
use time::OffsetDateTime;
use tokio::sync::mpsc;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn subscribers_receive_signed_request_events() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("hook-owner", true, true).await;
        let (sender, mut received) = mpsc::unbounded_channel::<(HeaderMap, String)>();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/hook", listener.local_addr().unwrap());
        let receiver = tokio::spawn(
            axum::serve(
                listener,
                Router::new().route(
                    "/hook",
                    post(move |headers: HeaderMap, body: String| {
                        let sender = sender.clone();
                        async move {
                            sender.send((headers, body)).unwrap();
                            "Received"
                        }
                    }),
                ),
            )
            .into_future(),
        );
        let types = response_json(
            fixture
                .browser_request(Method::GET, "/api/v1/event-types", &owner, Value::Null)
                .await,
            200,
        )
        .await;
        let names: Vec<&str> = types["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|event| event["type"].as_str().unwrap())
            .collect();
        assert_eq!(
            names,
            [
                "foxytail.media.added",
                "foxytail.request.completed",
                "foxytail.request.created"
            ]
        );
        let subscription = response_json(
            fixture
                .browser_request(
                    Method::POST,
                    "/api/v1/webhook-subscriptions",
                    &owner,
                    json!({"url": url, "eventTypes": ["foxytail.request.created"]}),
                )
                .await,
            201,
        )
        .await;
        let secret = subscription["secret"].as_str().unwrap().to_owned();
        let worker = tokio::spawn({
            let state = fixture.state.clone();
            async move { media_server::webhooks::run(&state).await }
        });
        let request = response_json(
            fixture
                .browser_request(
                    Method::POST,
                    "/api/v1/requests",
                    &owner,
                    json!({"kind": "movie", "title": "Webhook premiere"}),
                )
                .await,
            201,
        )
        .await;
        let (headers, body) = tokio::time::timeout(Duration::from_secs(30), received.recv())
            .await
            .expect("a webhook delivery")
            .unwrap();
        verify_webhook(&secret, &headers, &body, OffsetDateTime::now_utc()).unwrap();
        let event: Value = serde_json::from_str(&body).unwrap();
        assert_eq!(event["type"], "foxytail.request.created");
        assert_eq!(event["data"]["requestId"], request["id"]);
        assert_eq!(event["data"]["title"], "Webhook premiere");
        assert_eq!(
            event["subject"]["uri"],
            format!("foxytail://request/{}", request["id"].as_str().unwrap())
        );
        let deliveries_path = format!(
            "/api/v1/webhook-subscriptions/{}/deliveries",
            subscription["id"].as_str().unwrap()
        );
        let delivered = tokio::time::timeout(Duration::from_secs(30), async {
            loop {
                let deliveries = response_json(
                    fixture
                        .browser_request(Method::GET, &deliveries_path, &owner, Value::Null)
                        .await,
                    200,
                )
                .await;
                if deliveries["items"][0]["status"] == "delivered" {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await;
        worker.abort();
        receiver.abort();
        delivered.expect("the delivery is recorded as delivered");
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}
