use axum::{
    body::{Body, to_bytes},
    http::{Request, StatusCode},
};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    integrations::Integration,
    metadata::providers::{self, Reference},
    security,
};
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

async fn call(
    state: &media_server::AppState,
    token: &str,
    method: &str,
    path: &str,
    body: Value,
) -> (StatusCode, Value) {
    let response = media_server::router(state.clone())
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("authorization", format!("Bearer {token}"))
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 4 * 1024 * 1024)
        .await
        .unwrap();
    (
        status,
        if bytes.is_empty() {
            Value::Null
        } else {
            serde_json::from_slice(&bytes).unwrap()
        },
    )
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema; starts no servers"]
async fn imports_64_real_titles_without_files_and_enforces_boundaries() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.local_http = true;
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    let state = media_server::connect(config, true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0, username: "catalog-admin".into(), password: Uuid::new_v4().to_string(), admin: true, adult: true }).await.unwrap();
        let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&state.db).await.unwrap();
        let token = auth::new_session(&state, account, profile, "Catalog import test", false).await.unwrap().0;
        let integration = Integration { id: Uuid::new_v4(), kind: "tmdb".into(), base_url: "https://api.themoviedb.org".into(), encrypted_secret: security::encrypt("test-only-not-a-live-credential", &state.config.master_key).unwrap(), options: json!({"cache_ttl_seconds":3600}) };
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,$2,'TMDB test cache',$3,$4,$5)")
            .bind(integration.id).bind(&integration.kind).bind(&integration.base_url).bind(&integration.encrypted_secret).bind(&integration.options).execute(&state.db).await.unwrap();
        let movies = Uuid::new_v4();
        let series = Uuid::new_v4();
        for (library, kind) in [(movies,"movie"),(series,"series")] {
            sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,$2) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,$2,$3,(CASE $2 WHEN 'movie' THEN 'movies/tv' WHEN 'series' THEN 'series/tv' WHEN 'anime' THEN 'series/anime' WHEN 'music' THEN 'music' WHEN 'book' THEN 'books/books' WHEN 'children' THEN 'books/children' WHEN 'comic' THEN 'books/comics' WHEN 'manga' THEN 'books/manga' END),$3 FROM library").bind(library).bind(kind).bind(root.path().join(kind).to_string_lossy().to_string()).execute(&state.db).await.unwrap();
        }
        let entries: Vec<Value> = serde_json::from_str(include_str!("../../../scripts/demo/catalog.json")).unwrap();
        assert_eq!(entries.len(), 64);
        let mut first = Value::Null;
        for entry in entries {
            let reference: Reference = serde_json::from_value(entry["reference"].clone()).unwrap();
            let provider = if reference.entity == "movie" {
                json!({"id":reference.id.parse::<i32>().unwrap(),"adult":false,"title":entry["title"]})
            } else {
                json!({"id":reference.id.parse::<i32>().unwrap(),"adult":false,"name":entry["title"]})
            };
            let patch = providers::decode("tmdb", &reference, provider, providers::ContentScope::General).unwrap();
            sqlx::query("INSERT INTO provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,$2,$3,$4,$5,now()+interval '1 hour',$6)")
                .bind(integration.id).bind(&reference.entity).bind(&reference.id).bind(&reference.locale).bind(json!(patch)).bind(integration.configuration_signature()).execute(&state.db).await.unwrap();
            let library = if entry["kind"] == "movie" { movies } else { series };
            let input = json!({"integration_id":integration.id,"kind":entry["kind"],"reference":reference});
            let path = format!("/api/v1/libraries/{library}/catalog");
            let (status, result) = call(&state,&token,"POST",&path,input.clone()).await;
            assert_eq!(status,StatusCode::OK,"{result}");
            let (status, item) = call(&state,&token,"GET",&format!("/api/v1/items/{}", result["item_id"].as_str().unwrap()),Value::Null).await;
            assert_eq!(status,StatusCode::OK,"{item}");
            assert_eq!(item["title"],entry["title"]);
            assert_eq!(item["available"],false);
            if first.is_null() {
                first = result.clone();
                let (status, repeated) = call(&state,&token,"POST",&path,input).await;
                assert_eq!(status,StatusCode::OK,"{repeated}");
                assert_eq!(repeated["item_id"],result["item_id"]);
                assert_eq!(repeated["target_id"],result["target_id"]);
            }
            let detail = if entry["kind"] == "movie" { format!("/api/v1/movies/{}",result["target_id"].as_str().unwrap()) } else { format!("/api/v1/television/series/{}",result["target_id"].as_str().unwrap()) };
            let (status, detail) = call(&state,&token,"GET",&detail,Value::Null).await;
            assert_eq!(status,StatusCode::OK,"{detail}");
            assert!(detail["metadata"].is_object());
            assert_eq!(detail[if entry["kind"] == "movie" { "movie" } else { "series" }]["title"],entry["title"]);
        }
        for (path, count) in [(format!("/api/v1/movies?library_id={movies}&limit=200"),52),(format!("/api/v1/television/series?library_id={series}&limit=200"),12)] {
            let (status, result) = call(&state,&token,"GET",&path,Value::Null).await;
            assert_eq!(status,StatusCode::OK,"{result}");
            assert_eq!(result["items"].as_array().unwrap().len(),count);
        }
        let files: i64 = sqlx::query_scalar("SELECT count(*) FROM media_files").fetch_one(&state.db).await.unwrap();
        assert_eq!(files,0);
        let (status, _) = call(&state,&token,"POST",&format!("/api/v1/libraries/{series}/catalog"),json!({"integration_id":integration.id,"kind":"movie","reference":{"entity":"movie","id":"278","locale":"en-US"}})).await;
        assert_eq!(status,StatusCode::BAD_REQUEST);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(movies).execute(&state.db).await.unwrap();
        let (status, _) = call(&state,&token,"POST",&format!("/api/v1/libraries/{movies}/catalog"),json!({"integration_id":integration.id,"kind":"movie","reference":{"entity":"movie","id":"278","locale":"en-US"}})).await;
        assert_eq!(status,StatusCode::FORBIDDEN);
        let (status, _) = call(&state,"invalid","POST",&format!("/api/v1/libraries/{series}/catalog"),json!({"integration_id":integration.id,"kind":"series","reference":{"entity":"tv","id":"1396","locale":"en-US"}})).await;
        assert_eq!(status,StatusCode::UNAUTHORIZED);
    }).catch_unwind().await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
