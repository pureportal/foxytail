#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    metadata::providers::{Reference, decode},
    security,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and controlled permitted provider cache entries"]
async fn typed_search_resolution_scope_deduplication_and_session_guards() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("provider_requests_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    config.local_http = true;
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    for (username, admin) in [("admin", true), ("viewer", false)] {
        auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: username.into(),
                password: "Provider requests password".into(),
                adult: true,
                admin,
            },
        )
        .await
        .unwrap();
    }
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state))
            .await
            .unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(verify_provider_requests(&state, &origin))
        .catch_unwind()
        .await;

    server.abort();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}

async fn verify_provider_requests(state: &media_server::AppState, origin: &str) {
    let client = Client::new();
    let mut logins = Vec::new();
    for username in ["admin", "viewer"] {
        let response = client
            .post(format!("{origin}/api/v1/auth/login"))
            .json(&json!({ "username":username,"password":"Provider requests password"} ))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 200);
        let cookie = response.headers()["set-cookie"]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_owned();
        let identity: Value = response.json().await.unwrap();
        logins.push((cookie, identity));
    }

    let call = |who: usize, method, path: String, body: Value| {
        client
            .request(method, format!("{origin}/api/v1{path}"))
            .header("Cookie", &logins[who].0)
            .header("X-CSRF-Token", logins[who].1["csrf"].as_str().unwrap())
            .json(&body)
            .send()
    };

    let integration = Uuid::new_v4();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'tmdb','Movies and series','https://controlled-provider.test',$2,$3)").bind(integration).bind(security::encrypt("fixture-provider-key",&state.config.master_key).unwrap()).bind(json!({ "cache_ttl_seconds":3600} )).execute(&state.db).await.unwrap();

    let configuration: media_server::integrations::Integration = sqlx::query_as(
        "SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1",
    )
    .bind(integration)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let signature = configuration.configuration_signature();
    for (entity, id, title) in [
        ("movie", "42", "Film"),
        ("tv", "42", "Series"),
        ("movie", "43", "Quota Film"),
    ] {
        let reference = Reference {
            entity: entity.into(),
            id: id.into(),
            locale: "en".into(),
        };
        let raw = if entity == "movie" {
            json!({ "id":id.parse::<u64>().unwrap(),"adult":false,"title":title,"release_date":"2026-01-01","external_ids":{ "imdb_id":"tt0000042"} } )
        } else {
            json!({ "id":42,"adult":false,"name":title,"seasons":[{ "season_number":1} ]} )
        };
        let patch = decode(
            "tmdb",
            &reference,
            raw,
            media_server::metadata::providers::ContentScope::General,
        )
        .unwrap();
        sqlx::query("INSERT INTO provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,$2,$3,'en',$4,now()+interval '1 hour',$5)").bind(integration).bind(entity).bind(id).bind(json!(patch)).bind(&signature).execute(&state.db).await.unwrap();
    }

    let episodes = json!([{ "season":1,"episode":1,"provider_id":"4201","title":"First","air_date":"2026-01-01"} ,{ "season":1,"episode":2,"provider_id":"4202","title":"Second","air_date":"2026-01-02"} ]);
    sqlx::query("INSERT INTO provider_scope_cache(integration_id,entity,external_id,locale,scope,expires_at,configuration_signature) VALUES($1,'tv/42/season','1','en',$2,now()+interval '1 hour',$3)").bind(integration).bind(&episodes).bind(&signature).execute(&state.db).await.unwrap();

    let input = json!({ "integration_id":integration,"query":"Film","kind":"movie","locale":"en","page":1} );
    let hash = security::digest(&json!(["movie", "movie", "Film", "en", 1]).to_string());
    let page = json!({ "page":1,"next_page":null,"items":[{ "provider":"tmdb","reference":{ "entity":"movie","id":"42","locale":"en"} ,"kind":"movie","title":"Film","original_title":null,"year":2026,"artist":null,"author":null,"disambiguation":null} ]} );
    sqlx::query("INSERT INTO provider_search_cache(integration_id,query_hash,results,expires_at,configuration_signature) VALUES($1,$2,$3,now()+interval '1 hour',$4)").bind(integration).bind(hash).bind(&page).bind(&signature).execute(&state.db).await.unwrap();

    let providers = call(
        1,
        Method::GET,
        "/metadata/search/providers".into(),
        Value::Null,
    )
    .await
    .unwrap();
    assert_eq!(providers.status(), 200);
    let providers: Value = providers.json().await.unwrap();
    assert_eq!(providers[0]["id"], integration.to_string());
    assert!(
        !providers.to_string().contains("fixture-provider-key")
            && !providers.to_string().contains("controlled-provider.test")
    );

    let started = call(1, Method::POST, "/metadata/search".into(), input)
        .await
        .unwrap();
    assert_eq!(started.status(), 202);
    let operation: Value = started.json().await.unwrap();
    let operation = operation["id"].as_str().unwrap();
    assert!(job_dispatch::run_next(state).await.unwrap());
    let result: Value = call(
        1,
        Method::GET,
        format!("/provider-operations/{operation}"),
        Value::Null,
    )
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    assert_eq!(result["state"], "ready");
    assert_eq!(result["result"]["page"], page);
    assert_eq!(
        call(
            0,
            Method::GET,
            format!("/provider-operations/{operation}"),
            Value::Null
        )
        .await
        .unwrap()
        .status(),
        404
    );

    let mut requests = Vec::new();
    for who in [1, 0] {
        let response = call(
            who,
            Method::POST,
            "/requests/from-provider".into(),
            json!({ "integration_id":integration,"reference":{ "entity":"movie","id":"42","locale":"en"} ,"kind":"movie"} ),
        )
        .await
        .unwrap();
        assert_eq!(response.status(), 202);
        let operation: Value = response.json().await.unwrap();
        assert!(job_dispatch::run_next(state).await.unwrap());
        let result: Value = call(
            who,
            Method::GET,
            format!("/provider-operations/{}", operation["id"].as_str().unwrap()),
            Value::Null,
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(result["state"], "ready");
        requests.push(result["result"]["request"].clone());
    }
    assert_eq!(requests[0]["id"], requests[1]["id"]);
    assert_eq!(requests[0]["status"], "awaiting_approval");

    let request = requests[0]["id"].as_str().unwrap();
    let detail: Value = call(1, Method::GET, format!("/requests/{request}"), Value::Null)
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(detail["request"]["title"], "Film");
    assert_eq!(detail["request"]["provider"], "tmdb:movie");
    assert_eq!(detail["request"]["external_id"], "42");
    assert!(detail["request"].get("source_metadata").is_none());

    for scope in [
        json!({ "type":"season","season":1} ),
        json!({ "type":"episode","season":1,"episode":2} ),
    ] {
        let response: Value = call(
            0,
            Method::POST,
            "/requests/from-provider".into(),
            json!({ "integration_id":integration,"reference":{ "entity":"tv","id":"42","locale":"en"} ,"kind":"series","scope":scope} ),
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert!(job_dispatch::run_next(state).await.unwrap());
        let result: Value = call(
            0,
            Method::GET,
            format!("/provider-operations/{}", response["id"].as_str().unwrap()),
            Value::Null,
        )
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
        assert_eq!(result["state"], "ready");
        let id = result["result"]["request"]["id"].as_str().unwrap();
        assert_ne!(id, request);
        let detail: Value = call(0, Method::GET, format!("/requests/{id}"), Value::Null)
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(detail["request"]["scope"], scope);
        assert_eq!(
            detail["episodes"].as_array().unwrap().len(),
            if scope["type"] == "season" { 2 } else { 1 }
        );
        assert!(
            detail["episodes"]
                .as_array()
                .unwrap()
                .iter()
                .all(|e| e["available"] == false)
        );
    }

    assert_eq!(
        call(
            1,
            Method::POST,
            "/requests".into(),
            json!({ "title":"Spoof","kind":"movie","provider":"tmdb","external_id":"42"} )
        )
        .await
        .unwrap()
        .status(),
        422
    );

    assert_eq!(
        call(
            1,
            Method::POST,
            "/requests/from-provider".into(),
            json!({ "integration_id":integration,"reference":{ "entity":"movie","id":"42","locale":"en"} ,"kind":"adult"} )
        )
        .await
        .unwrap()
        .status(),
        403
    );

    let started: Value = call(
        1,
        Method::POST,
        "/requests/from-provider".into(),
        json!({ "integration_id":integration,"reference":{ "entity":"movie","id":"42","locale":"en"} ,"kind":"movie"} ),
    )
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    let operation = started["id"].as_str().unwrap();
    assert_eq!(
        call(
            1,
            Method::DELETE,
            format!("/provider-operations/{operation}"),
            Value::Null
        )
        .await
        .unwrap()
        .status(),
        204
    );
    assert!(job_dispatch::run_next(state).await.unwrap());
    let result: Value = call(
        1,
        Method::GET,
        format!("/provider-operations/{operation}"),
        Value::Null,
    )
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    assert_eq!(result["state"], "cancelled");

    let viewer_profile = logins[1].1["profile_id"].as_str().unwrap();
    let configured = call(
        0,
        Method::PUT,
        format!("/profiles/{viewer_profile}/request-policy"),
        json!({"revision":1,"auto_approve":false,"daily_limit":1}),
    )
    .await
    .unwrap();
    assert_eq!(configured.status(), 200);
    let limited = call(1,Method::POST,"/requests/from-provider".into(),json!({"integration_id":integration,"reference":{"entity":"movie","id":"43","locale":"en"},"kind":"movie"})).await.unwrap();
    assert_eq!(limited.status(), 202);
    let limited: Value = limited.json().await.unwrap();
    assert!(job_dispatch::run_next(state).await.unwrap());
    let limited: Value = call(
        1,
        Method::GET,
        format!("/provider-operations/{}", limited["id"].as_str().unwrap()),
        Value::Null,
    )
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    assert_eq!(limited["state"], "failed");
    assert_eq!(limited["error_code"], "request_quota_reached");
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM requests WHERE external_id='43'")
            .fetch_one(&state.db)
            .await
            .unwrap(),
        0
    );
    let usage: Value = call(1, Method::GET, "/requests/quota".into(), Value::Null)
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(usage["used"], 1);

    let approved = call(
        0,
        Method::PUT,
        format!("/profiles/{viewer_profile}/request-policy"),
        json!({"revision":2,"daily_limit":null,"auto_approve":true}),
    )
    .await
    .unwrap();
    assert_eq!(approved.status(), 200);
    let approved:Value = call(1,Method::POST,"/requests/from-provider".into(),json!({"integration_id":integration,"reference":{"entity":"movie","id":"43","locale":"en"},"kind":"movie"})).await.unwrap().json().await.unwrap();
    assert!(job_dispatch::run_next(state).await.unwrap());
    let approved: Value = call(
        1,
        Method::GET,
        format!("/provider-operations/{}", approved["id"].as_str().unwrap()),
        Value::Null,
    )
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    assert_eq!(approved["state"], "ready");
    assert_eq!(
        sqlx::query_scalar::<_, String>("SELECT status FROM requests WHERE external_id='43'")
            .fetch_one(&state.db)
            .await
            .unwrap(),
        "monitoring"
    );

    let started: Value = call(
        1,
        Method::POST,
        "/requests/from-provider".into(),
        json!({ "integration_id":integration,"reference":{ "entity":"movie","id":"42","locale":"en"} ,"kind":"movie"} ),
    )
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    let operation = started["id"].as_str().unwrap();
    sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1")
        .bind(
            logins[1].1["session_id"]
                .as_str()
                .unwrap()
                .parse::<Uuid>()
                .unwrap(),
        )
        .execute(&state.db)
        .await
        .unwrap();
    assert!(job_dispatch::run_next(state).await.unwrap());
    assert_eq!(
        sqlx::query_scalar::<_, String>("SELECT state FROM provider_operations WHERE id=$1")
            .bind(operation.parse::<Uuid>().unwrap())
            .fetch_one(&state.db)
            .await
            .unwrap(),
        "cancelled"
    );
}
