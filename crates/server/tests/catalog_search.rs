use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Response};
use serde_json::{Value, json};
use std::{collections::HashSet, time::Instant};
use uuid::Uuid;

#[path = "catalog_search/grouping.rs"]
mod grouping;

struct CatalogClient {
    client: Client,
    origin: String,
    token: String,
}
impl CatalogClient {
    async fn get(&self, parameters: &[(&str, String)]) -> Response {
        self.client
            .get(format!("{}/api/v1/items", self.origin))
            .bearer_auth(&self.token)
            .query(parameters)
            .send()
            .await
            .unwrap()
    }
    async fn page(&self, parameters: &[(&str, String)]) -> Value {
        let response = self.get(parameters).await;
        let status = response.status();
        let value = response.json().await.unwrap();
        assert_eq!(status, 200);
        value
    }
}

async fn library(state: &AppState, name: &str, protected: bool) -> Uuid {
    let id = Uuid::new_v4();
    sqlx::query("WITH library AS (INSERT INTO libraries(id,name,protected) VALUES($1,$2,$4) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$3,'movies/tv',$3 FROM library")
        .bind(id)
        .bind(name)
        .bind(state.config.data_root.join(name).to_string_lossy().as_ref())
        .bind(protected)
        .execute(&state.db)
        .await
        .unwrap();
    id
}

fn ids(page: &Value) -> Vec<Uuid> {
    page["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["id"].as_str().unwrap().parse().unwrap())
        .collect()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema"]
async fn indexed_catalog_search_stable_continuations_and_effective_access() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let server =
        tokio::spawn(axum::serve(listener, media_server::router(state.clone())).into_future());
    let outcome = std::panic::AssertUnwindSafe(async {
        let mut clients = Vec::new();
        let mut identities = Vec::new();
        for (username, admin) in [("catalog-admin", true), ("catalog-viewer", false)] {
            let account = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,
                username: username.into(),
                password: Uuid::new_v4().simple().to_string(),
                admin,
                adult: admin,
            }).await.unwrap();
            let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
                .bind(account).fetch_one(&state.db).await.unwrap();
            let (token, identity) = auth::new_session(&state, account, profile, "Catalog test", false).await.unwrap();
            clients.push(CatalogClient { client: Client::new(), origin: origin.clone(), token });
            identities.push(identity);
        }
        let public = library(&state, "public", false).await;
        let protected = library(&state, "protected", true).await;
        let admin = &clients[0];
        let viewer = &clients[1];
        for profile in [identities[0].profile_id, identities[1].profile_id] {
            sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)")
                .bind(public).bind(profile).execute(&state.db).await.unwrap();
        }
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)")
            .bind(protected).bind(identities[0].profile_id).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title,created_at,metadata) SELECT md5(n::text)::uuid,$1,'movie','Synthetic catalog '||n,n::text,'2026-01-01'::timestamptz,jsonb_build_object('aliases',ARRAY['Étoile Astrale','星界旅行']) FROM generate_series(1,120) n")
            .bind(public).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) SELECT md5('private-'||n)::uuid,$1,'movie','Private synthetic '||n,n::text FROM generate_series(1,5) n")
            .bind(protected).execute(&state.db).await.unwrap();
        let base = [("library_id", public.to_string()), ("limit", "50".into())];
        let first = viewer.page(&base).await;
        let original = ids(&first);
        assert_eq!(original.len(), 50);
        assert!(!first.to_string().contains("next_offset"));
        let cursor = first["next_cursor"].as_str().unwrap().to_owned();
        let anchor = original[49];
        let new = Uuid::new_v4();
        sqlx::query("DELETE FROM items WHERE id=$1").bind(anchor).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie','New scan result','new')")
            .bind(new).bind(public).execute(&state.db).await.unwrap();
        let mut next = base.to_vec(); next.push(("cursor", cursor.clone()));
        let second = viewer.page(&next).await;
        assert_eq!(ids(&second).len(), 50);
        assert!(ids(&second).iter().all(|id| !original.contains(id) && *id != new));
        next[2].1 = second["next_cursor"].as_str().unwrap().to_owned();
        let final_page = viewer.page(&next).await;
        assert_eq!(ids(&final_page).len(), 20);
        assert!(final_page["next_cursor"].is_null());
        let all: HashSet<_> = original.iter().chain(ids(&second).iter()).chain(ids(&final_page).iter()).copied().collect();
        assert_eq!(all.len(), 120);
        assert_eq!(ids(&viewer.page(&base).await)[0], new);
        let mut tampered = base.to_vec();
        tampered.push(("cursor", format!("{}{}", if cursor.starts_with('0') { '1' } else { '0' }, &cursor[1..])));
        assert_eq!(viewer.get(&tampered).await.status(), 400);
        tampered[2].1 = "ab".repeat(513);
        assert_eq!(viewer.get(&tampered).await.status(), 400);
        next[2].1 = cursor.clone();
        next.push(("query", "catalog".into()));
        assert_eq!(viewer.get(&next).await.status(), 400);
        next.pop();
        next.push(("favorites", "true".into()));
        assert_eq!(viewer.get(&next).await.status(), 400);
        next.pop();
        assert_eq!(admin.get(&next).await.status(), 400);
        let (other_token, _) = auth::new_session(&state, identities[1].account_id, identities[1].profile_id, "Second session", false).await.unwrap();
        let other_session = CatalogClient { client: Client::new(), origin: origin.clone(), token: other_token };
        assert_eq!(other_session.get(&next).await.status(), 400);
        sqlx::query("DELETE FROM library_grants WHERE library_id=$1 AND profile_id=$2")
            .bind(public).bind(identities[1].profile_id).execute(&state.db).await.unwrap();
        assert!(ids(&viewer.page(&next).await).is_empty());
        let hidden = admin.page(&[("library_id",protected.to_string())]).await;
        assert!(ids(&hidden).is_empty());
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '15 minutes' WHERE id=$1")
            .bind(identities[0].session_id).execute(&state.db).await.unwrap();
        let private_page = admin.page(&[("library_id",protected.to_string()),("limit","2".into())]).await;
        assert_eq!(ids(&private_page).len(), 2);
        let private_parameters = [("library_id",protected.to_string()),("cursor",private_page["next_cursor"].as_str().unwrap().into())];
        sqlx::query("UPDATE sessions SET unlocked_until=NULL WHERE id=$1")
            .bind(identities[0].session_id).execute(&state.db).await.unwrap();
        assert_eq!(admin.get(&private_parameters).await.status(), 400);
        let scoped = original[0];
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)")
            .bind(identities[0].profile_id).bind(scoped).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration) VALUES($1,$2,4,100)")
            .bind(identities[0].profile_id).bind(scoped).execute(&state.db).await.unwrap();
        for filter in ["favorites","continue_watching"] {
            assert_eq!(ids(&admin.page(&[("library_id",public.to_string()),(filter,"true".into())]).await),vec![scoped]);
        }
        for query in ["ASTRALE étoile", "étoile", "星界", "catalog Synthetic"] {
            assert_eq!(ids(&admin.page(&[("library_id",public.to_string()),("query",query.into()),("limit","200".into())]).await).len(),119);
        }
        assert!(ids(&admin.page(&[("library_id",public.to_string()),("query","%".into())]).await).is_empty());
        sqlx::query("UPDATE items SET title='Literal_%\\ marker',metadata=jsonb_build_object('aliases',ARRAY['Replacement alias']) WHERE id=$1")
            .bind(scoped).execute(&state.db).await.unwrap();
        for query in ["_%\\", "replacement"] {
            assert_eq!(ids(&admin.page(&[("query",query.into())]).await),vec![scoped]);
        }
        for parameter in [("offset","50"),("limit","0"),("limit","201"),("section","unknown"),("sort","unknown"),("query","\n")] {
            assert_eq!(admin.get(&[(parameter.0,parameter.1.into())]).await.status(),400);
        }
        sqlx::query("UPDATE items SET metadata=jsonb_build_object('aliases',42) WHERE id=$1")
            .bind(scoped).execute(&state.db).await.unwrap();
        assert!(ids(&admin.page(&[("query","replacement".into())]).await).is_empty());
        grouping::verify(&state, admin, &identities[0]).await;
    }).catch_unwind().await;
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

#[tokio::test]
#[ignore = "Measures a synthetic 100,000-item corpus using configured PostgreSQL and Redis"]
async fn hundred_thousand_item_catalog_query_probe() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let server =
        tokio::spawn(axum::serve(listener, media_server::router(state.clone())).into_future());
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,
            username:"catalog-probe".into(), password:Uuid::new_v4().simple().to_string(), admin:false, adult:false,
        }).await.unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(account).fetch_one(&state.db).await.unwrap();
        let (token,_) = auth::new_session(&state,account,profile,"Catalog probe",false).await.unwrap();
        let client = CatalogClient { client:Client::new(), origin:origin.clone(), token };
        let library = library(&state,"benchmark",false).await;
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library).bind(profile).execute(&state.db).await.unwrap();
        let seed = Instant::now();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title,metadata,created_at) SELECT md5(n::text)::uuid,$1,CASE WHEN n%4=0 THEN 'music' ELSE 'movie' END,CASE WHEN n%10=0 THEN 'Aurora Voyage '||n WHEN n%10=1 THEN '深空旅行 '||n ELSE 'Synthetic catalog '||n END,n::text,jsonb_build_object('aliases',ARRAY['Étoile Astrale '||n,'星界旅行 '||n]),'2026-01-01'::timestamptz+(n/10)*interval '1 second' FROM generate_series(1,100000) n")
            .bind(library).execute(&state.db).await.unwrap();
        for table in ["items","libraries","library_grants","favorites","progress"] {
            sqlx::query(sqlx::AssertSqlSafe(format!("ANALYZE {table}"))).execute(&state.db).await.unwrap();
        }
        let seed_ms = seed.elapsed().as_secs_f64()*1000.;
        let corpus: i64 = sqlx::query_scalar("SELECT count(*) FROM items").fetch_one(&state.db).await.unwrap();
        assert_eq!(corpus,100000);
        let database_version: String = sqlx::query_scalar("SELECT version()").fetch_one(&state.db).await.unwrap();
        let queries = ["","Aurora","Voyage Aurora","星界","深空","No matching synthetic title","ÉTOILE astrale","sy"];
        let mut trials = Vec::new();
        for phase in ["initial","warm"] {
            for trial in 0..if phase=="initial" { 1 } else { 30 } {
                for (index,query) in queries.iter().enumerate() {
                    let started = Instant::now();
                    let page = client.page(&[("query",(*query).into())]).await;
                    let milliseconds = started.elapsed().as_secs_f64()*1000.;
                    assert_eq!(ids(&page).len(),if index==5 { 0 } else { 50 });
                    trials.push(json!({"phase":phase,"scenario":index,"trial":trial,"elapsed_ms":milliseconds,"returned":ids(&page).len(),"failed":false}));
                }
            }
        }
        let all_first = client.page(&[("limit","200".into())]).await;
        let mut visited: HashSet<_> = ids(&all_first).into_iter().collect();
        let mut cursor = all_first["next_cursor"].as_str().unwrap().to_owned();
        let mut last = Value::Null;
        let seek_start = Instant::now();
        for _ in 0..499 {
            last = client.page(&[("limit","200".into()),("cursor",cursor.clone())]).await;
            for id in ids(&last) { assert!(visited.insert(id), "Repeated catalog item"); }
            if let Some(next) = last["next_cursor"].as_str() { cursor=next.into(); }
        }
        assert_eq!(ids(&last).len(),200);
        assert!(last["next_cursor"].is_null());
        assert_eq!(visited.len(),100000);
        let mut warmed: Vec<f64> = trials.iter().filter(|trial|trial["phase"]=="warm").map(|trial|trial["elapsed_ms"].as_f64().unwrap()).collect();
        warmed.sort_by(f64::total_cmp);
        let report = json!({
            "schema_version":"catalog-probe-v1",
            "date_utc":chrono::Utc::now(),
            "status":"development_measurement",
            "reference_server_qualified":false,
            "database_hardware":"not inventoried",
            "application_os":std::env::consts::OS,
            "application_architecture":std::env::consts::ARCH,
            "database_version":database_version,
            "source_sha256":media_server::security::digest(concat!(include_str!("../src/catalog/browse.rs"),include_str!("../migrations/0027_catalog_search.sql"),include_str!("catalog_search.rs"))),
            "corpus":"100000 synthetic titles with title tokens, multilingual aliases and repeated timestamps",
            "seed_ms":seed_ms,
            "concurrency":1,
            "cache":"initial means first query after insertion/analyze; no database or OS cache flush",
            "http":"loopback production Axum; database and Redis use configured development services",
            "warmed_trials":warmed.len(),
            "warmed_p50_ms":warmed[warmed.len()/2],
            "warmed_p95_ms":warmed[(warmed.len()*95).div_ceil(100)-1],
            "warmed_max_ms":warmed.last(),
            "traversal":{"pages":500,"page_size":200,"elapsed_ms":seek_start.elapsed().as_secs_f64()*1000.,"final_cursor":null},
            "trials":trials,
        });
        if let Some(output) = std::env::var_os("CATALOG_BENCHMARK_OUTPUT") {
            tokio::fs::write(output,serde_json::to_vec_pretty(&report).unwrap()).await.unwrap();
        }
        println!("100000-item probe: {} warmed trials; p95 {} ms",warmed.len(),report["warmed_p95_ms"]);
    }).catch_unwind().await;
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
