#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/jobs.rs"]
mod queued;

#[path = "support/server.rs"]
mod server;

#[path = "support/manual_seasons.rs"]
mod seasons;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs, security,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

struct Api {
    client: Client,
    origin: String,
    token: String,
}

impl Api {
    async fn call(&self, method: Method, path: &str, body: Value) -> reqwest::Response {
        self.client
            .request(method, format!("{}{path}", self.origin))
            .bearer_auth(&self.token)
            .json(&body)
            .send()
            .await
            .unwrap()
    }
    async fn get(&self, path: &str) -> Value {
        let response = self.call(Method::GET, path, Value::Null).await;
        assert_eq!(response.status(), 200);
        response.json().await.unwrap()
    }
}

struct Case {
    title: &'static str,
    kind: &'static str,
    scope: Value,
    season: u32,
    episode: u32,
    claims: &'static str,
    color: &'static str,
    review: bool,
    known_provider_id: Option<&'static str>,
}

async fn video(state: &AppState, path: &Path, color: &str) {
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
                &format!("color=c={color}:size=128x72:rate=10:duration=1"),
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
            ])
            .arg(path)
            .status()
            .await
            .unwrap()
            .success()
    );
}

async fn verify_case(
    state: &AppState,
    api: &Api,
    integration: Uuid,
    library: Uuid,
    incoming: &Path,
    case: Case,
) {
    let response = api
        .call(
            Method::POST,
            "/api/v1/requests",
            json!({"kind":case.kind,"title":case.title,"scope":case.scope}),
        )
        .await;
    assert_eq!(response.status(), 200);
    let request: Value = response.json().await.unwrap();
    let request_id: Uuid = serde_json::from_value(request["id"].clone()).unwrap();
    let expected: Vec<(i32, i32, Option<String>)> = sqlx::query_as(
        "SELECT season,episode,provider_id FROM request_episodes WHERE request_id=$1",
    )
    .bind(request_id)
    .fetch_all(&state.db)
    .await
    .unwrap();
    assert_eq!(
        expected,
        vec![(case.season as i32, case.episode as i32, None)]
    );
    assert!(
        sqlx::query_scalar::<_, bool>("SELECT source_metadata IS NULL FROM requests WHERE id=$1")
            .bind(request_id)
            .fetch_one(&state.db)
            .await
            .unwrap()
    );
    if let Some(provider_id) = case.known_provider_id {
        sqlx::query("UPDATE request_episodes SET provider_id=$2 WHERE request_id=$1")
            .bind(request_id)
            .bind(provider_id)
            .execute(&state.db)
            .await
            .unwrap();
    }
    let acquisition = Uuid::new_v4();
    let folder = format!("foxytail-{acquisition}");
    let source = incoming.join(&folder);
    tokio::fs::create_dir(&source).await.unwrap();
    video(state, &source.join("episode.mp4"), case.color).await;
    tokio::fs::write(source.join("episode.nfo"),format!("<episodedetails><title>Downloaded episode</title>{}<uniqueid type='tmdb'>990001</uniqueid></episodedetails>",case.claims)).await.unwrap();
    sqlx::query("UPDATE requests SET status='validating' WHERE id=$1")
        .bind(request_id)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,library_id,fingerprint,download_id,status,source_directory) VALUES($1,$2,$3,$4,$5,$5,'validating',$6)")
        .bind(acquisition).bind(request_id).bind(integration).bind(library).bind(acquisition.to_string()).bind(format!("/downloads/{folder}")).execute(&state.db).await.unwrap();
    let result = media_server::acquisition_import::run(state, acquisition).await;
    if case.known_provider_id.is_some() {
        assert_eq!(result.unwrap_err().to_string(), "import_identity_mismatch");
        let review = api
            .get(&format!(
                "/api/v1/integrations/{integration}/downloads/{acquisition}/import-review"
            ))
            .await;
        let confirmed=api.call(Method::POST,&format!("/api/v1/integrations/{integration}/action"),json!({"action":"import","download_id":acquisition.to_string(),"confirmation":{"manifest_hash":review["manifest_hash"],"identity_confirmed":true,"files":[{"file_index":0,"season":case.season,"episodes":[case.episode]}]}})).await;
        assert_eq!(confirmed.status(), 200);
        queued::run(state, &format!("acquisition_import:{acquisition}")).await;
        let detail = api.get(&format!("/api/v1/requests/{request_id}")).await;
        assert_eq!(detail["request"]["status"], "needs_attention");
        assert_eq!(detail["request"]["reason"], "import_identity_mismatch");
        assert_eq!(detail["items"], json!([]));
        let root: String =
            sqlx::query_scalar("SELECT path FROM library_folders WHERE library_id=$1")
                .bind(library)
                .fetch_one(&state.db)
                .await
                .unwrap();
        assert!(!Path::new(&root).join(&folder).join("episode.mp4").exists());
        return;
    }
    if case.review {
        assert!(result.is_err());
        let attention = api.get(&format!("/api/v1/requests/{request_id}")).await;
        assert_eq!(attention["request"]["status"], "needs_attention");
        assert_eq!(attention["request"]["reason"], "import_episode_scope");
        assert_eq!(attention["items"], json!([]));
        let review = api
            .get(&format!(
                "/api/v1/integrations/{integration}/downloads/{acquisition}/import-review"
            ))
            .await;
        assert_eq!(review["episodes"].as_array().unwrap().len(), 1);
        assert_eq!(review["episodes"][0]["episode"], case.episode);
        assert_eq!(
            review["episode_numbering"],
            if case.kind == "anime" {
                "absolute"
            } else {
                "season"
            }
        );
        let confirmed=api.call(Method::POST,&format!("/api/v1/integrations/{integration}/action"),json!({"action":"import","download_id":acquisition.to_string(),"confirmation":{"manifest_hash":review["manifest_hash"],"identity_confirmed":true,"files":[{"file_index":0,"season":if case.kind=="anime" {Value::Null}else{json!(case.season)},"episodes":[case.episode]}]}})).await;
        assert_eq!(confirmed.status(), 200);
        queued::run(state, &format!("acquisition_import:{acquisition}")).await;
    } else {
        result.unwrap();
    }
    let detail = api.get(&format!("/api/v1/requests/{request_id}")).await;
    assert_eq!(detail["request"]["status"], "available");
    assert_eq!(detail["items"].as_array().unwrap().len(), 1);
    let item_id: Uuid = serde_json::from_value(detail["items"][0]["id"].clone()).unwrap();
    let item = &detail["items"][0];
    assert_eq!(item["metadata"]["series_title"], case.title);
    assert_eq!(
        sqlx::query_scalar::<_, String>(
            "SELECT metadata_provenance->'series_title'->>'source' FROM items WHERE id=$1"
        )
        .bind(item_id)
        .fetch_one(&state.db)
        .await
        .unwrap(),
        "user"
    );
    if case.kind == "anime" {
        assert_eq!(
            item["metadata"]["absolute_episode_numbers"],
            json!([case.episode])
        );
    } else {
        assert_eq!(item["metadata"]["season"], case.season);
        assert_eq!(item["metadata"]["episode_numbers"], json!([case.episode]));
    }
    let bound: Option<Uuid> =
        sqlx::query_scalar("SELECT item_id FROM request_episode_items WHERE request_id=$1")
            .bind(request_id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(bound, Some(item_id));
    let series: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM tv_series WHERE library_id=$1 AND title=$2")
            .bind(library)
            .bind(case.title)
            .fetch_optional(&state.db)
            .await
            .unwrap();
    assert!(
        series.is_some(),
        "Missing series {}: metadata={}, catalog={:?}",
        case.title,
        item["metadata"],
        sqlx::query_as::<_, (Uuid, String)>("SELECT id,title FROM tv_series WHERE library_id=$1")
            .bind(library)
            .fetch_all(&state.db)
            .await
            .unwrap()
    );
    let series = series.unwrap();
    let edited = api
        .call(
            Method::PATCH,
            &format!("/api/v1/items/{item_id}"),
            json!({"title":"Edited episode","metadata":item["metadata"],"locked_fields":[]}),
        )
        .await;
    assert_eq!(edited.status(), 204);
    assert_eq!(
        sqlx::query_scalar::<_, Uuid>(
            "SELECT e.series_id FROM tv_episode_items m JOIN tv_episodes e ON e.id=m.episode_id WHERE m.item_id=$1",
        )
        .bind(item_id)
        .fetch_one(&state.db)
        .await
        .unwrap(),
        series
    );
    let user: Value = sqlx::query_scalar(
        "SELECT payload FROM metadata_sources WHERE item_id=$1 AND source='user'",
    )
    .bind(item_id)
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(user["provenance"]["request_id"], request_id.to_string());
    assert!(
        user["catalog"]["series_anchor"]
            .as_str()
            .unwrap()
            .starts_with("manual:")
    );
    assert_eq!(
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM tv_expected_catalogs WHERE series_id=$1 AND source_key=$2"
        )
        .bind(series)
        .bind(format!("request:{request_id}"))
        .fetch_one(&state.db)
        .await
        .unwrap(),
        1
    );
    assert_eq!(
        jobs::fingerprint(&source.join("episode.mp4"))
            .await
            .unwrap(),
        jobs::fingerprint(Path::new(
            &sqlx::query_scalar::<_, String>(
                "SELECT path FROM media_files WHERE item_id=$1 AND available"
            )
            .bind(item_id)
            .fetch_one(&state.db)
            .await
            .unwrap()
        ))
        .await
        .unwrap()
    );
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn manual_episode_and_season_scopes_import_with_their_requested_numbering() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome=std::panic::AssertUnwindSafe(async {
        let account=auth::insert_account(&state,AccountInput{name:None,child:false,birth_year:None,rating_offset:0,username:"scope-admin".into(),password:security::token(),adult:true,admin:true}).await.unwrap();
        let profile=sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&state.db).await.unwrap();
        let(token,_)=auth::new_session(&state,account,profile,"Scope test",false).await.unwrap();
        let api=Api{client:Client::new(),origin,token};
        let incoming=root.path().join("incoming");tokio::fs::create_dir(&incoming).await.unwrap();
        let integration=Uuid::new_v4();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'sabnzbd','Manual scope imports','http://127.0.0.1:9',$2,$3)")
            .bind(integration).bind(security::encrypt("scope-fixture",&state.config.master_key).unwrap()).bind(json!({"download_path":{"remote_root":"/downloads","local_root":incoming}})).execute(&state.db).await.unwrap();
        let mut libraries=std::collections::HashMap::new();
        for kind in ["series","anime"] {
            let directory=root.path().join(kind);tokio::fs::create_dir(&directory).await.unwrap();
            let library=Uuid::new_v4();
            sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,$2) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,$2,$3,(CASE $2 WHEN 'movie' THEN 'movies/tv' WHEN 'series' THEN 'series/tv' WHEN 'anime' THEN 'series/anime' WHEN 'music' THEN 'music' WHEN 'book' THEN 'books/books' WHEN 'children' THEN 'books/children' WHEN 'comic' THEN 'books/comics' WHEN 'manga' THEN 'books/manga' END),$3 FROM library")
                .bind(library).bind(kind).bind(jobs::safe_path(root.path(),&directory).await.unwrap().to_string_lossy().as_ref()).execute(&state.db).await.unwrap();
            libraries.insert(kind,library);
        }
        for case in [
            Case{title:"Manual ordered episode",kind:"series",scope:json!({"type":"episode","season":2,"episode":3}),season:2,episode:3,claims:"<season>2</season><episode>3</episode>",color:"red",review:false,known_provider_id:None},
            Case{title:"Manual mapped episode",kind:"series",scope:json!({"type":"episode","season":2,"episode":5}),season:2,episode:5,claims:"<season>2</season><episode>6</episode>",color:"green",review:true,known_provider_id:None},
            Case{title:"Manual absolute episode",kind:"anime",scope:json!({"type":"absolute_episode","episode":17}),season:0,episode:17,claims:"<season>9</season><episode>3</episode><absolute_episode>17</absolute_episode>",color:"blue",review:false,known_provider_id:None},
            Case{title:"Manual mapped absolute",kind:"anime",scope:json!({"type":"absolute_episode","episode":18}),season:0,episode:18,claims:"<season>9</season><episode>3</episode><absolute_episode>19</absolute_episode>",color:"yellow",review:true,known_provider_id:None},
            Case{title:"Known identity contradiction",kind:"series",scope:json!({"type":"episode","season":2,"episode":9}),season:2,episode:9,claims:"<season>2</season><episode>9</episode>",color:"white",review:false,known_provider_id:Some("990002")},
        ] {let library=libraries[case.kind];verify_case(&state,&api,integration,library,&incoming,case).await;}
        seasons::verify(&state, &api, integration, libraries["series"], &incoming).await;
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error)
    }
}
