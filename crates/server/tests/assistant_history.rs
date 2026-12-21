use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::future::IntoFuture;
use uuid::Uuid;

async fn request(origin: &str, token: &str, method: Method, route: &str, body: Value) -> Response {
    let builder = Client::new()
        .request(method, format!("{origin}{route}"))
        .bearer_auth(token);
    let builder = if body.is_null() {
        builder
    } else {
        builder.json(&body)
    };
    builder.send().await.unwrap()
}

async fn value(origin: &str, token: &str, route: &str) -> Value {
    let response = request(origin, token, Method::GET, route, Value::Null).await;
    assert_eq!(response.status(), 200, "{route}");
    response.json().await.unwrap()
}

async fn admin(state: &AppState) -> (String, Uuid) {
    let account = auth::insert_account(
        state,
        AccountInput {
            name: "assistant-admin".into(),
            child: false,
            birth_year: None,
            rating_offset: 0,
            admin: true,
            adult: true,
        },
    )
    .await
    .unwrap();
    let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let token = auth::new_session(state, account, profile, "Assistant test", false)
        .await
        .unwrap()
        .0;
    sqlx::query("UPDATE sessions SET settings_until=now()+interval '10 minutes'")
        .execute(&state.db)
        .await
        .unwrap();
    (token, profile)
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis with an isolated schema"]
async fn assistant_history_searches_and_settings() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let server = tokio::spawn(
        axum::serve(listener, media_server::router(state.clone()).unwrap()).into_future(),
    );
    let outcome = std::panic::AssertUnwindSafe(async {
        let (token, profile) = admin(&state).await;
        let request_id = Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,protected,status,scope,search_names) VALUES($1,$2,'anime','Euphoria',false,'monitoring','{\"type\":\"title\"}',ARRAY['Yuuforia'])")
            .bind(request_id).bind(profile).execute(&state.db).await.unwrap();
        let indexer = Uuid::new_v4();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,priority) VALUES($1,'newznab','Indexer A','https://indexer.example','sealed',1)")
            .bind(indexer).execute(&state.db).await.unwrap();
        let search = Uuid::new_v4();
        sqlx::query("INSERT INTO release_searches(id,request_id,indexer_id,profile_id,policy,total,queries) VALUES($1,$2,$3,$4,'{}',2,ARRAY['Euphoria','Yuuforia'])")
            .bind(search).bind(request_id).bind(indexer).bind(profile).execute(&state.db).await.unwrap();
        for (title, eligible, score, reasons) in [
            ("Euphoria.US.S01E01.1080p.WEB.H264-GRP", false, 40, json!(["title_mismatch"])),
            ("[Group] Euphoria - 01 [1080p]", true, 180, json!(["title_year_matched"])),
        ] {
            sqlx::query("INSERT INTO release_candidates(id,search_id,guid,release,assessment) VALUES($1,$2,$3,$4,$5)")
                .bind(Uuid::new_v4())
                .bind(search)
                .bind(title)
                .bind(json!({"title": title, "size": 734003200}))
                .bind(json!({"eligible": eligible, "score": score, "reasons": reasons}))
                .execute(&state.db)
                .await
                .unwrap();
        }
        let searches = value(&origin, &token, &format!("/api/v1/requests/{request_id}/release-searches")).await;
        let latest = &searches["items"][0];
        assert_eq!(latest["indexer"], "Indexer A");
        assert_eq!(latest["queries"], json!(["Euphoria", "Yuuforia"]));
        assert_eq!((latest["found"].as_i64(), latest["usable"].as_i64()), (Some(2), Some(1)));
        assert_eq!(latest["reasons"], json!([{"reason": "title_mismatch", "count": 1}]));
        assert_eq!(latest["releases"][0]["title"], "[Group] Euphoria - 01 [1080p]");
        assert_eq!(latest["releases"][1]["usable"], false);
        assert_eq!(latest["releases"][0]["size"], 734003200);

        sqlx::query("INSERT INTO ai_runs(id,task,title,request_id,subject_id,evidence_hash,state,result,summary,provider,model,attempts,sources,created_at,finished_at) VALUES($1,'release_names','Euphoria',$2,$2,'hash','answered','names_found','Yuuforia Found under its romanized title.','claude','claude-sonnet-5-5',$3,$4,now()-interval '1 minute',now())")
            .bind(Uuid::new_v4())
            .bind(request_id)
            .bind(json!([
                {"provider": "codex", "model": null, "status": "limited", "duration_ms": 900},
                {"provider": "claude", "model": "claude-sonnet-5-5", "status": "answered", "duration_ms": 12000}
            ]))
            .bind(json!([{"title": "Anime News Network", "url": "https://www.animenewsnetwork.com/encyclopedia/anime.php?id=13245"}]))
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO ai_runs(id,task,title,state,attempts,finished_at) VALUES($1,'book_explain','Pride and Prejudice','failed',$2,now())")
            .bind(Uuid::new_v4())
            .bind(json!([{"provider": "openai", "model": "gpt-6.1-terra", "status": "failed", "duration_ms": 300}]))
            .execute(&state.db)
            .await
            .unwrap();
        let history = value(&origin, &token, "/api/v1/ai/history").await;
        let runs = history["runs"].as_array().unwrap();
        assert_eq!(runs.len(), 2);
        assert_eq!(runs[0]["task"], "book_explain");
        assert_eq!(runs[1]["result"], "names_found");
        assert_eq!(runs[1]["attempts"][0]["status"], "limited");
        assert_eq!(runs[1]["sources"][0]["title"], "Anime News Network");
        assert!(history["next"].is_null());
        let failed = value(&origin, &token, "/api/v1/ai/history?failed=true").await;
        assert_eq!(failed["runs"].as_array().unwrap().len(), 1);
        let scoped = value(&origin, &token, &format!("/api/v1/ai/history?request={request_id}&task=release_names")).await;
        assert_eq!(scoped["runs"][0]["title"], "Euphoria");

        let overview = value(&origin, &token, "/api/v1/ai").await;
        assert_eq!(overview["ready"], false);
        let anonymous = Client::new()
            .get(format!("{origin}/api/v1/ai/settings"))
            .send()
            .await
            .unwrap();
        assert_eq!(anonymous.status(), 401);
        let settings = value(&origin, &token, "/api/v1/ai/settings").await;
        assert_eq!(settings["tasks"][0]["id"], "assistant");
        let openrouter = settings["providers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|provider| provider["provider"] == "openrouter")
            .unwrap();
        assert_eq!(openrouter["keySignIn"], true);
        let started = request(&origin, &token, Method::POST, "/api/v1/ai/settings/providers/openrouter/sign-in", json!({"returnUrl": "/settings/ai"})).await;
        assert_eq!(started.status(), 200);
        let prompt: Value = started.json().await.unwrap();
        let link = url::Url::parse(prompt["url"].as_str().unwrap()).unwrap();
        assert_eq!(link.host_str(), Some("openrouter.ai"));
        let query: std::collections::HashMap<_, _> = link.query_pairs().into_owned().collect();
        assert!(query["callback_url"].starts_with(&format!("{origin}/settings/ai?state=")));
        let replayed = request(&origin, &token, Method::POST, "/api/v1/ai/settings/providers/openrouter/sign-in/code", json!({"code": "abc", "state": "wrong"})).await;
        assert_eq!(replayed.status(), 400);
        let selected = request(&origin, &token, Method::PUT, "/api/v1/ai/settings/tasks/assistant", json!({"provider": "openrouter", "model": "openai/gpt-6.1-terra", "effort": "low"})).await;
        assert_eq!(selected.status(), 200);
        let overview = value(&origin, &token, "/api/v1/ai").await;
        assert_eq!(overview["ready"], true);    })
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
