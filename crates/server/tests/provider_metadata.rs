#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use axum::{Router, http::StatusCode, routing::get};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    integrations::Integration,
    metadata::{
        self,
        providers::{self, Reference, decode},
        transport,
    },
    security,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use uuid::Uuid;

async fn complete_refresh(state: &media_server::AppState, response: reqwest::Response) {
    assert_eq!(response.status(), 202, "{}", response.text().await.unwrap());
    let started: Value = response.json().await.unwrap();
    let operation: Uuid = started["id"].as_str().unwrap().parse().unwrap();
    assert!(job_dispatch::run_next(state).await.unwrap());
    let status: String = sqlx::query_scalar("SELECT state FROM provider_operations WHERE id=$1")
        .bind(operation)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(status, "ready");
}

async fn complete_metadata_merge(state: &media_server::AppState, library: Uuid) {
    loop {
        let status: String = sqlx::query_scalar("SELECT state FROM jobs WHERE idempotency_key=$1")
            .bind(format!("metadata_merge:{library}"))
            .fetch_one(&state.db)
            .await
            .unwrap();
        if status == "done" {
            return;
        }
        assert_eq!(status, "queued");
        assert!(
            media_server::jobs::run_one(state, media_server::jobs::Workload::Library)
                .await
                .unwrap()
        );
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema"]
async fn provider_cache_merge_authorization_and_shared_circuit_control() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "admin".into(),
            password: "Provider test password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let integration = Integration {
        id: Uuid::new_v4(),
        kind: "tmdb".into(),
        base_url: format!("https://provider-{}.test", Uuid::new_v4().simple()),
        encrypted_secret: security::encrypt("test-key", &state.config.master_key).unwrap(),
        options: json!({"cache_ttl_seconds":3600}),
    };
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,$2,'Provider boundary test',$3,$4,$5)").bind(integration.id).bind(&integration.kind).bind(&integration.base_url).bind(&integration.encrypted_secret).bind(&integration.options).execute(&state.db).await.unwrap();
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state))
            .await
            .unwrap();
    });
    let response_listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let response_origin = format!("http://{}", response_listener.local_addr().unwrap());
    let boundary = tokio::spawn(async move {
        axum::serve(
            response_listener,
            Router::new()
                .route(
                    "/limited",
                    get(|| async {
                        (
                            StatusCode::TOO_MANY_REQUESTS,
                            [("Retry-After", "90")],
                            "Rate limited",
                        )
                    }),
                )
                .route(
                    "/limited-without-delay",
                    get(|| async { (StatusCode::TOO_MANY_REQUESTS, "Rate limited") }),
                )
                .route(
                    "/success",
                    get(|| async {
                        (
                            [("X-RateLimit-Limit", "10"), ("X-RateLimit-Remaining", "9")],
                            "Success",
                        )
                    }),
                ),
        )
        .await
        .unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let login = client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"admin","password":"Provider test password"})).send().await.unwrap();
        assert_eq!(login.status(),200);
        let cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity:Value=login.json().await.unwrap();
        let call=|method,path:String,body:Value| client.request(method,format!("{origin}{path}")).header("Cookie",&cookie).header("X-CSRF-Token",identity["csrf"].as_str().unwrap()).json(&body).send();
        let manifests:Value=call(Method::GET,"/api/v1/metadata/providers".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(manifests.as_array().unwrap().len(),4);
        let omdb = manifests.as_array().unwrap().iter().find(|m|m["provider"]=="omdb").unwrap();
        assert_eq!(omdb["search"],false);
        assert_eq!(omdb["artwork"],false);
        assert!(manifests.as_array().unwrap().iter().filter(|m|m["provider"]!="omdb" && m["provider"]!="mdblist").all(|m| m["episode_orders"]==false && m["artwork"]==true && !m["artwork_entities"].as_array().unwrap().is_empty()));
        assert!(manifests.as_array().unwrap().iter().all(|m| !m["artwork_entities"].as_array().unwrap().iter().any(|entity|entity=="artist")));
        let library=Uuid::new_v4();
        let item=Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Movies') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie','/read-only','movies/tv','/read-only' FROM library").bind(library).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie','Filename','filename')").bind(item).bind(library).execute(&state.db).await.unwrap();
        let mut tx=state.db.begin().await.unwrap();
        metadata::apply_sources(&mut tx,item,vec![("file",Some(json!({"fields":{"title":"Filename"}}))),("nfo",Some(json!({"fields":{"title":"Local title"}})))]).await.unwrap();
        tx.commit().await.unwrap();
        let signature=integration.configuration_signature();
        let reference=Reference{ entity:"movie".into(),id:"42".into(),locale:"en".into() };
        let patch=decode("tmdb",&reference,json!({"id":42,"adult":false,"title":"Provider title","overview":"Provider overview","release_date":"2026-03-01"}),providers::ContentScope::General).unwrap();
        sqlx::query("INSERT INTO provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'movie','42','en',$2,now()+interval '1 hour',$3)").bind(integration.id).bind(json!(patch)).bind(&signature).execute(&state.db).await.unwrap();
        let route=format!("/api/v1/items/{item}/metadata");
        let body=json!({"integration_id":integration.id,"reference":reference});
        complete_refresh(&state,call(Method::POST,format!("{route}/refresh"),body.clone()).await.unwrap()).await;
        let merged:Value=call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(merged["title"],"Local title");
        assert_eq!(merged["metadata"]["overview"],"Provider overview");
        assert_eq!(merged["external_ids"]["tmdb:movie"]["entity"],"movie");
        assert_eq!(merged["provenance"]["overview"]["provider"],"tmdb");
        assert_eq!(merged["provenance"]["overview"]["locale"],"en");
        assert_eq!(merged["provenance"]["overview"]["confidence"],1.0);
        assert!(merged["provenance"]["overview"]["fetched_at"].is_string());
        let policy_route=format!("/api/v1/libraries/{library}/metadata-policy");
        let policy:Value=call(Method::GET,policy_route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(policy["order"],json!(["file","provider","tags","nfo","user"]));
        assert_eq!(call(Method::PUT,policy_route.clone(),json!({"order":["file","provider","provider","nfo","user"],"fields":{}})).await.unwrap().status(),400);
        let preferred=json!({"order":["file","nfo","tags","provider","user"],"fields":{}});
        assert_eq!(call(Method::PUT,policy_route.clone(),preferred.clone()).await.unwrap().status(),204);
        complete_metadata_merge(&state,library).await;
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT title FROM items WHERE id=$1").bind(item).fetch_one(&state.db).await.unwrap(),"Provider title");
        let field_rule=json!({"order":["file","nfo","tags","provider","user"],"fields":{"title":["file","provider","tags","nfo","user"]}});
        assert_eq!(call(Method::PUT,policy_route.clone(),field_rule.clone()).await.unwrap().status(),204);
        complete_metadata_merge(&state,library).await;
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT title FROM items WHERE id=$1").bind(item).fetch_one(&state.db).await.unwrap(),"Local title");
        assert_eq!(call(Method::PUT,policy_route.clone(),field_rule).await.unwrap().status(),204);
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT state FROM jobs WHERE idempotency_key=$1").bind(format!("metadata_merge:{library}")).fetch_one(&state.db).await.unwrap(),"done");
        let credits:Value=call(Method::GET,"/api/v1/metadata/credits".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(credits[0]["provider"],"tmdb");
        let count:i64=sqlx::query_scalar("SELECT count(*) FROM metadata_history WHERE item_id=$1").bind(item).fetch_one(&state.db).await.unwrap();
        complete_refresh(&state,call(Method::POST,format!("{route}/refresh"),body.clone()).await.unwrap()).await;
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM metadata_history WHERE item_id=$1").bind(item).fetch_one(&state.db).await.unwrap(),count);
        assert_eq!(call(Method::PATCH,format!("/api/v1/items/{item}"),json!({"title":"Manual title","metadata":{"overview":"Manual overview"},"locked_fields":["title","overview"]})).await.unwrap().status(),204);
        complete_refresh(&state,call(Method::POST,format!("{route}/refresh"),body.clone()).await.unwrap()).await;
        let locked:Value=call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(locked["title"],"Manual title");
        assert_eq!(locked["metadata"]["overview"],"Manual overview");
        assert_eq!(call(Method::PATCH,format!("/api/v1/items/{item}"),json!({"title":"Manual title","metadata":{},"locked_fields":[]})).await.unwrap().status(),204);
        complete_refresh(&state,call(Method::POST,format!("{route}/refresh"),body.clone()).await.unwrap()).await;
        let cleared:Value=call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert!(cleared["metadata"].get("overview").is_none());
        assert_eq!(call(Method::PATCH,format!("/api/v1/items/{item}"),json!({"title":"Another edit","metadata":{"year":2025},"locked_fields":[]})).await.unwrap().status(),204);
        complete_refresh(&state,call(Method::POST,format!("{route}/refresh"),body.clone()).await.unwrap()).await;
        let still_cleared:Value=call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert!(still_cleared["metadata"].get("overview").is_none());
        assert_eq!(call(Method::DELETE,format!("{route}/fields/overview/override"),Value::Null).await.unwrap().status(),204);
        let reset:Value=call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(reset["metadata"]["overview"],"Provider overview");
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        assert_eq!(call(Method::POST,format!("{route}/refresh"),body.clone()).await.unwrap().status(),404);
        assert_eq!(call(Method::GET,policy_route.clone(),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::PUT,policy_route,preferred).await.unwrap().status(),404);
        assert_eq!(call(Method::DELETE,format!("{route}/fields/overview/override"),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::POST,"/api/v1/integrations".into(),json!({"kind":"musicbrainz","name":"Missing contact","base_url":"https://musicbrainz.org","secret":""})).await.unwrap().status(),400);
        transport::acquire(&state,&integration).await.unwrap();
        assert_eq!(transport::acquire(&state,&Integration{ id:Uuid::new_v4(), ..integration.clone() }).await.unwrap_err().0,StatusCode::TOO_MANY_REQUESTS);
        let limited=client.get(format!("{response_origin}/limited")).send().await.unwrap();
        assert_eq!(transport::check_response(&state,&integration,&limited).await.unwrap_err().0,StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(transport::acquire(&state,&integration).await.unwrap_err().0,StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(transport::fetch(&state,&integration,&reference,providers::ContentScope::General).await.unwrap().fields["overview"],"Provider overview");
        let key=format!("foxytail:provider:{}",security::digest(&format!("tmdb:{}",url::Url::parse(&integration.base_url).unwrap().host_str().unwrap())));
        let mut redis=state.redis.clone();
        let ttl:i64=redis::cmd("TTL").arg(format!("{key}:cooldown")).query_async(&mut redis).await.unwrap();
        assert!((85..=90).contains(&ttl));
        let limited_without_delay=client.get(format!("{response_origin}/limited-without-delay")).send().await.unwrap();
        assert_eq!(transport::check_response(&state,&integration,&limited_without_delay).await.unwrap_err().0,StatusCode::TOO_MANY_REQUESTS);
        let ttl:i64=redis::cmd("TTL").arg(format!("{key}:cooldown")).query_async(&mut redis).await.unwrap();
        assert!((85..=90).contains(&ttl));
        redis::cmd("DEL").arg(format!("{key}:cooldown")).arg(format!("{key}:failures")).query_async::<i64>(&mut redis).await.unwrap();
        assert_eq!(transport::check_response(&state,&integration,&limited_without_delay).await.unwrap_err().0,StatusCode::TOO_MANY_REQUESTS);
        assert_eq!(transport::acquire(&state,&integration).await.unwrap_err().1,"provider_cooling_down");
        let ttl:i64=redis::cmd("TTL").arg(format!("{key}:cooldown")).query_async(&mut redis).await.unwrap();
        assert!((25..=30).contains(&ttl));
        redis::cmd("DEL").arg(format!("{key}:cooldown")).arg(format!("{key}:gate")).arg(format!("{key}:failures")).query_async::<i64>(&mut redis).await.unwrap();
        for _ in 0..3 { transport::failure(&state,&integration,None).await.unwrap(); }
        assert_eq!(transport::acquire(&state,&integration).await.unwrap_err().0,StatusCode::SERVICE_UNAVAILABLE);
        let success=client.get(format!("{response_origin}/success")).send().await.unwrap();
        transport::check_response(&state,&integration,&success).await.unwrap();
        let ttl:i64=redis::cmd("PTTL").arg(format!("{key}:gate")).query_async(&mut redis).await.unwrap();
        assert!((5500..=6100).contains(&ttl));
        sqlx::query("UPDATE provider_cache SET expires_at=now()-interval '1 second' WHERE integration_id=$1").bind(integration.id).execute(&state.db).await.unwrap();
        assert_eq!(transport::fetch(&state,&integration,&reference,providers::ContentScope::General).await.unwrap_err().0,StatusCode::SERVICE_UNAVAILABLE);
    }).catch_unwind().await;
    server.abort();
    boundary.abort();
    let key = format!(
        "foxytail:provider:{}",
        security::digest(&format!(
            "tmdb:{}",
            url::Url::parse(&integration.base_url)
                .unwrap()
                .host_str()
                .unwrap()
        ))
    );
    redis::cmd("DEL")
        .arg(format!("{key}:cooldown"))
        .arg(format!("{key}:gate"))
        .arg(format!("{key}:failures"))
        .query_async::<i64>(&mut state.redis.clone())
        .await
        .unwrap();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
