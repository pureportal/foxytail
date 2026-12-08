#[allow(dead_code)]
#[path = "support/licence.rs"]
mod licence;

use axum::{Json, Router, extract::State, http::StatusCode, routing::post};
use licence::{DAY, Grant};
use media_server::billing::{self, api::plan, licence_file, licensed_encoder};
use pureportal_billing::{
    BillingError, Clock, HubClient, PlayPurchaseProof, StoreState,
    catalog::{Channel, OfferKind, Plan},
};
use serde_json::{Value, json};
use std::{
    future::IntoFuture,
    sync::{
        Arc, Mutex,
        atomic::{AtomicI64, Ordering},
    },
};

struct Hub {
    issuer: String,
    clock: Arc<AtomicI64>,
    grant: Mutex<Option<(String, i64)>>,
}

async fn register() -> (StatusCode, Json<Value>) {
    (
        StatusCode::CREATED,
        Json(json!({ "holderId": "hld_1", "credential": "hc_1" })),
    )
}

async fn token(State(hub): State<Arc<Hub>>) -> Json<Value> {
    let iat = hub.clock.load(Ordering::SeqCst);
    let grant = hub.grant.lock().unwrap().clone();
    let token = match &grant {
        Some((channel, paid_through)) => licence::token(&Grant {
            plan: "plus",
            issuer: &hub.issuer,
            holder: "hld_1",
            channel,
            iat,
            exp: (paid_through + 3 * DAY).min(iat + 14 * DAY),
            paid_through: Some(*paid_through),
        }),
        None => licence::token(&Grant {
            plan: "free",
            issuer: &hub.issuer,
            holder: "hld_1",
            channel: "web",
            iat,
            exp: iat + 30 * DAY,
            paid_through: None,
        }),
    };
    Json(json!({
        "token": token,
        "expiresAt": "2026-12-31T00:00:00Z",
        "plan": if grant.is_some() { "plus" } else { "free" },
        "credential": "hc_1",
    }))
}

async fn purchase_ids() -> Json<Value> {
    Json(json!({
        "obfuscatedAccountId": "acc_hld_1",
        "obfuscatedProfileId": "prf_bnd_1",
        "binding": "bnd_1",
        "expiresAt": "2026-12-31T00:00:00Z",
    }))
}

async fn play_purchase(State(hub): State<Arc<Hub>>, Json(proof): Json<Value>) -> Json<Value> {
    assert_eq!(proof["binding"], "bnd_1");
    let paid_through = hub.clock.load(Ordering::SeqCst) + 30 * DAY;
    *hub.grant.lock().unwrap() = Some(("google-play".into(), paid_through));
    Json(json!({ "state": "active", "plan": "plus" }))
}

async fn start_hub(clock: Arc<AtomicI64>) -> (String, tokio::task::JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let hub = Arc::new(Hub {
        issuer: url.clone(),
        clock,
        grant: Mutex::new(None),
    });
    let router = Router::new()
        .route("/api/v1/holders/register", post(register))
        .route("/api/v1/holders/{id}/token", post(token))
        .route(
            "/api/v1/stores/google-play/purchase-ids",
            post(purchase_ids),
        )
        .route("/api/v1/stores/google-play/purchases", post(play_purchase))
        .with_state(hub);
    let task = tokio::spawn(async move {
        axum::serve(listener, router).into_future().await.unwrap();
    });
    (url, task)
}

fn clock_at(time: &Arc<AtomicI64>) -> Clock {
    let time = time.clone();
    Arc::new(move || time.load(Ordering::SeqCst))
}

async fn buy_plus_on_play(hub_url: &str, server: &pureportal_billing::LicenceClient) {
    let offer = billing::app().offers(Channel::GooglePlay)[0].clone();
    let ids = server
        .with_credential(async |hub, stored| {
            hub.google_play_purchase_ids(&stored.credential, Some(&offer.offer_id))
                .await
        })
        .await
        .unwrap();
    let verdict = HubClient::new(hub_url)
        .unwrap()
        .submit_google_play_purchase(
            None,
            &PlayPurchaseProof {
                package_name: "net.foxytail.media".into(),
                purchase_token: "play-token".into(),
                kind: OfferKind::Subscription,
                binding: Some(ids.binding),
            },
        )
        .await
        .unwrap();
    assert_eq!(verdict.state, StoreState::Active);
}

#[tokio::test]
async fn plus_bought_in_the_play_app_unlocks_the_server_and_every_client() {
    let time = Arc::new(AtomicI64::new(licence::now()));
    let (hub_url, _hub) = start_hub(time.clone()).await;
    let directory = tempfile::tempdir().unwrap();
    let server = licence::client(&hub_url, directory.path(), clock_at(&time));
    let free = billing::refresh(&server).await.unwrap();
    assert_eq!(free.snapshot.plan, Plan::Free);
    assert!(free.holder_id.is_none());
    assert_eq!(licensed_encoder(Some("h264_qsv"), &free.snapshot), None);

    buy_plus_on_play(&hub_url, &server).await;
    let granted = billing::refresh(&server).await.unwrap();
    assert_eq!(granted.snapshot.plan, Plan::Plus);
    assert_eq!(
        granted.claims.as_ref().unwrap().ch.as_deref(),
        Some("google-play")
    );
    assert_eq!(
        licensed_encoder(Some("h264_qsv"), &granted.snapshot),
        Some("h264_qsv")
    );
    for channel in [Channel::Web, Channel::Msstore, Channel::GooglePlay] {
        let view = plan(&server, server.current().unwrap(), channel);
        assert_eq!(view.plan, "plus");
        assert!(view.linked);
        assert!(view.subscription);
        for key in licence::plus_entitlements() {
            assert!(view.entitlements.contains(&key), "{key}");
        }
        assert!(!view.offers.is_empty());
    }
}

#[tokio::test]
async fn an_offline_server_keeps_plus_until_the_token_expires_then_falls_back_to_free() {
    let start = licence::now();
    let time = Arc::new(AtomicI64::new(start));
    let (hub_url, hub) = start_hub(time.clone()).await;
    let directory = tempfile::tempdir().unwrap();
    let server = licence::client(&hub_url, directory.path(), clock_at(&time));
    buy_plus_on_play(&hub_url, &server).await;
    let granted = billing::refresh(&server).await.unwrap();
    let expires = granted.claims.as_ref().unwrap().exp;
    assert_eq!(expires, start + 14 * DAY);
    let stored = server.stored().unwrap().unwrap();

    hub.abort();
    let _ = hub.await;
    time.store(start + 13 * DAY, Ordering::SeqCst);
    assert!(matches!(
        billing::refresh(&server).await,
        Err(BillingError::PaymentsUnavailable)
    ));
    let offline = server.current().unwrap();
    assert_eq!(offline.snapshot.plan, Plan::Plus);
    assert!(offline.snapshot.has(billing::OFFLINE_DOWNLOADS));

    time.store(
        expires + pureportal_billing::LICENCE_LEEWAY_SECONDS,
        Ordering::SeqCst,
    );
    let expired = server.current().unwrap();
    assert_eq!(expired.snapshot.plan, Plan::Free);
    assert!(expired.snapshot.entitlements.is_empty());
    assert_eq!(licensed_encoder(Some("h264_qsv"), &expired.snapshot), None);
    assert_eq!(plan(&server, expired, Channel::Web).plan, "free");
    assert_eq!(server.stored().unwrap(), Some(stored));
}

#[tokio::test]
async fn licence_files_import_only_for_this_installation() {
    let time = Arc::new(AtomicI64::new(licence::now()));
    let (hub_url, hub) = start_hub(time.clone()).await;
    let directory = tempfile::tempdir().unwrap();
    let server = licence::client(&hub_url, directory.path(), clock_at(&time));
    server.register().await.unwrap();
    let issuer = HubClient::new(&hub_url).unwrap().issuer().to_owned();
    hub.abort();
    let now = time.load(Ordering::SeqCst);
    let file = |holder: &str| {
        licence::token(&Grant {
            plan: "plus",
            issuer: &issuer,
            holder,
            channel: "web",
            iat: now,
            exp: now + 365 * DAY,
            paid_through: None,
        })
    };
    let error = licence_file::import(&server, directory.path(), "not a licence").unwrap_err();
    assert_eq!(
        (error.0, error.1),
        (StatusCode::BAD_REQUEST, "invalid_licence")
    );
    let error = licence_file::import(&server, directory.path(), &file("hld_other")).unwrap_err();
    assert_eq!(
        (error.0, error.1),
        (StatusCode::CONFLICT, "licence_other_installation")
    );
    let imported =
        licence_file::import(&server, directory.path(), &format!("{}\n", file("hld_1"))).unwrap();
    assert_eq!(imported.snapshot.plan, Plan::Plus);
    assert_eq!(imported.snapshot.valid_until, Some(now + 365 * DAY));
    assert_eq!(server.stored().unwrap().unwrap().credential, "hc_1");
}
