#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/server.rs"]
mod server;

use axum::{
    Json,
    extract::{Query, State},
    http::header,
    response::IntoResponse,
    routing::{get, post},
};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    io::Write,
    sync::{Arc, Mutex},
    time::Duration,
};
use uuid::Uuid;

const CAPS: &str = "<caps><limits max='100' default='50'/><searching><search available='yes' supportedParams='q'/><book-search available='yes' supportedParams='title,author'/></searching><categories><category id='7000' name='Books'><subcat id='7020' name='EBook'/><subcat id='7030' name='Comics'/></category><category id='3000' name='Audio'/></categories></caps>";

#[derive(Clone, Default)]
struct Boundary {
    searches: Arc<Mutex<Vec<HashMap<String, String>>>>,
}

async fn indexer(
    State(boundary): State<Boundary>,
    Query(query): Query<HashMap<String, String>>,
) -> axum::response::Response {
    let body = match query["t"].as_str() {
        "caps" => CAPS.to_owned(),
        "book" => {
            boundary.searches.lock().unwrap().push(query.clone());
            let item = |guid: &str, title: &str| {
                format!(
                    "<item><title>{title}</title><guid>{guid}</guid><n:attr name='size' value='2048000'/><n:attr name='category' value='7020'/></item>"
                )
            };
            format!(
                "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='3'/>{}{}{}</channel></rss>",
                item("audio", "Frank Herbert - Dune (Unabridged) MP3"),
                item("other", "Brian Herbert - Dune House Atreides EPUB"),
                item("epub", "Frank.Herbert-Dune.1965.RETAIL.EPUB-GROUP"),
            )
        }
        "get" => {
            assert_eq!(query["id"], "epub");
            include_str!("fixtures/valid.nzb").to_owned()
        }
        other => panic!("Unexpected indexer function {other}"),
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

async fn edition_indexer(Query(query): Query<HashMap<String, String>>) -> axum::response::Response {
    let body = match query["t"].as_str() {
        "caps" => CAPS.to_owned(),
        "book" | "search" => {
            let item = |guid: &str, title: &str| {
                format!(
                    "<item><title>{title}</title><guid>{guid}</guid><n:attr name='size' value='2048000'/><n:attr name='category' value='7020'/></item>"
                )
            };
            format!(
                "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='2'/>{}{}</channel></rss>",
                item("english", "Frank.Herbert-Dune.1965.RETAIL.EPUB-GROUP"),
                item("german", "Frank.Herbert-Der.Wuestenplanet.GERMAN.EPUB-GRP"),
            )
        }
        "get" => include_str!("fixtures/valid.nzb")
            .replace("Synthetic file", &format!("Synthetic {} file", query["id"])),
        other => panic!("Unexpected indexer function {other}"),
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

async fn downloader(body: String) -> axum::response::Response {
    assert!(body.contains("test-downloader-key"));
    Json(json!({"status":true,"download_ids":[Uuid::new_v4()]})).into_response()
}

fn epub(path: &std::path::Path) {
    let mut writer = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let options =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for (name, content) in [
        ("mimetype", "application/epub+zip"),
        (
            "META-INF/container.xml",
            r#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#,
        ),
        (
            "content.opf",
            r#"<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Dune</dc:title><dc:creator>Frank Herbert</dc:creator></metadata><manifest><item id="one" href="one.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="one"/></spine></package>"#,
        ),
        (
            "one.xhtml",
            r#"<html xmlns="http://www.w3.org/1999/xhtml"><body><p>Arrakis.</p></body></html>"#,
        ),
    ] {
        writer.start_file(name, options).unwrap();
        writer.write_all(content.as_bytes()).unwrap();
    }
    writer.finish().unwrap();
}

async fn run_kind(state: &media_server::AppState, kind: &str) {
    sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'").bind(kind).execute(&state.db).await.unwrap();
    assert!(
        job_dispatch::run_next(state).await.unwrap(),
        "No {kind} job ran"
    );
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled Newznab/SABnzbd HTTP boundaries"]
async fn book_requests_search_books_reject_audiobooks_and_import_every_format() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("books_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "admin".into(),
            password: "Book acquisition password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let (profile, account): (Uuid, Uuid) = sqlx::query_as("SELECT id,account_id FROM profiles")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, _) = auth::new_session(&state, account, profile, "Book tests", false)
        .await
        .unwrap();
    let (state, origin, api) = server::serve(state).await;
    let boundary = Boundary::default();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let boundary_origin = format!("http://{}", listener.local_addr().unwrap());
    let router = axum::Router::new()
        .route("/indexer/api", get(indexer))
        .route("/downloader/api", post(downloader))
        .with_state(boundary.clone());
    let fake = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::builder().timeout(Duration::from_secs(15)).build().unwrap();
        let call = |method, path: String, body: Value| {
            client
                .request(method, format!("{origin}/api/v1{path}"))
                .bearer_auth(&token)
                .json(&body)
                .send()
        };
        assert_eq!(call(Method::POST, "/integrations".into(), json!({"kind":"newznab","name":"Books indexer","base_url":format!("{boundary_origin}/indexer"),"secret":"test-indexer-key"})).await.unwrap().status(), 200);
        let incoming = directory.path().join("incoming");
        let root = directory.path().join("books");
        tokio::fs::create_dir_all(&incoming).await.unwrap();
        tokio::fs::create_dir_all(&root).await.unwrap();
        let created: Value = call(Method::POST, "/integrations".into(), json!({"kind":"sabnzbd","name":"Books downloader","base_url":format!("{boundary_origin}/downloader"),"secret":"test-downloader-key","options":{"download_path":{"remote_root":"/downloads","local_root":incoming}}})).await.unwrap().json().await.unwrap();
        let downloader = created["id"].as_str().unwrap().to_owned();
        let library: Value = call(Method::POST, "/libraries".into(), json!({"name":"Books","roots":[{"folder":root}]})).await.unwrap().json().await.unwrap();
        let root = root.join("Books").join("Books");
        sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
        let request = Uuid::new_v4();
        let source = json!({"provider":"openlibrary","reference":{"entity":"work","id":"OL893415W","locale":"en"},"fields":{"title":"Dune","author":"Frank Herbert","authors":["Frank Herbert"],"year":1965},"external_ids":{"openlibrary:work":{"entity":"work","id":"OL893415W"}},"fetched_at":chrono::Utc::now(),"attribution":"Open Library"});
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,provider,external_id,status,source_metadata) VALUES($1,$2,'book','Dune','openlibrary','OL893415W','monitoring',$3)").bind(request).bind(profile).bind(source).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)").bind(request).bind(profile).execute(&state.db).await.unwrap();
        let monitor = call(Method::PUT, format!("/requests/{request}/search-monitor"), json!({"generation":null,"enabled":true,"interval_seconds":300,"automatic":{"downloader_id":downloader,"category":"books"}})).await.unwrap();
        assert_eq!(monitor.status(), 200, "{}", monitor.text().await.unwrap());
        run_kind(&state, "release_search").await;
        let search = boundary.searches.lock().unwrap()[0].clone();
        assert_eq!(search["title"], "Dune");
        assert_eq!(search["author"], "Frank Herbert");
        assert_eq!(search["cat"], "7000");
        let candidates: Vec<(Value, Value)> = sqlx::query_as("SELECT c.release,c.assessment FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.request_id=$1").bind(request).fetch_all(&state.db).await.unwrap();
        let assessment = |title: &str| candidates.iter().find(|(release, _)| release["title"] == title).unwrap().1.clone();
        assert_eq!(assessment("Frank Herbert - Dune (Unabridged) MP3")["eligible"], false);
        assert!(assessment("Frank Herbert - Dune (Unabridged) MP3")["reasons"].as_array().unwrap().contains(&json!("audiobook_release")));
        let chosen = assessment("Frank.Herbert-Dune.1965.RETAIL.EPUB-GROUP");
        assert_eq!(chosen["eligible"], true);
        assert_eq!(chosen["review_required"], false);
        assert!(chosen["score"].as_i64().unwrap() > assessment("Brian Herbert - Dune House Atreides EPUB")["score"].as_i64().unwrap());
        run_kind(&state, "automatic_acquire").await;
        run_kind(&state, "download_submit").await;
        let acquisition: Uuid = sqlx::query_scalar("SELECT id FROM acquisitions WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();
        let folder = format!("foxytail-{acquisition}");
        let download = incoming.join(&folder);
        tokio::fs::create_dir_all(&download).await.unwrap();
        epub(&download.join("Frank.Herbert-Dune.epub"));
        let mut mobi = vec![0u8; 60];
        mobi.extend_from_slice(b"BOOKMOBI");
        mobi.resize(256, 0);
        tokio::fs::write(download.join("Frank.Herbert-Dune.mobi"), mobi).await.unwrap();
        tokio::fs::write(download.join("Frank.Herbert-Dune.nfo"), b"release notes").await.unwrap();
        sqlx::query("UPDATE acquisitions SET status='validating',source_directory=$2,library_id=$3 WHERE id=$1").bind(acquisition).bind(format!("/downloads/{folder}")).bind(library["id"].as_str().unwrap().parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        sqlx::query("UPDATE requests SET status='validating' WHERE id=$1").bind(request).execute(&state.db).await.unwrap();
        media_server::acquisition_import::run(&state, acquisition).await.unwrap();
        let target = root.join("Frank Herbert").join("Dune (1965)");
        assert!(target.join("Dune.epub").is_file());
        assert!(target.join("Dune.mobi").is_file());
        assert!(!target.join("Dune.nfo").exists());
        let detail: Value = call(Method::GET, format!("/requests/{request}"), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(detail["request"]["status"], "available");
        let books: Value = call(Method::GET, "/books".into(), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(books["items"].as_array().unwrap().len(), 1);
        let mut formats: Vec<&str> = books["items"][0]["formats"].as_array().unwrap().iter().map(|format| format.as_str().unwrap()).collect();
        formats.sort();
        assert_eq!(formats, ["epub", "mobi"]);
        assert_eq!(books["items"][0]["authors"], json!(["Frank Herbert"]));
    })
    .catch_unwind()
    .await;
    fake.abort();
    drop(api);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled Newznab/SABnzbd HTTP boundaries"]
async fn book_requests_keep_searching_until_every_requested_language_is_imported() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("books_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "admin".into(),
            password: "Book languages password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let (profile, account): (Uuid, Uuid) = sqlx::query_as("SELECT id,account_id FROM profiles")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, _) = auth::new_session(&state, account, profile, "Book tests", false)
        .await
        .unwrap();
    let (state, origin, api) = server::serve(state).await;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let boundary_origin = format!("http://{}", listener.local_addr().unwrap());
    let router = axum::Router::new()
        .route("/indexer/api", get(edition_indexer))
        .route("/downloader/api", post(downloader));
    let fake = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::builder().timeout(Duration::from_secs(15)).build().unwrap();
        let call = |method, path: String, body: Value| {
            client
                .request(method, format!("{origin}/api/v1{path}"))
                .bearer_auth(&token)
                .json(&body)
                .send()
        };
        assert_eq!(call(Method::POST, "/integrations".into(), json!({"kind":"newznab","name":"Books indexer","base_url":format!("{boundary_origin}/indexer"),"secret":"test-indexer-key"})).await.unwrap().status(), 200);
        let incoming = directory.path().join("incoming");
        let root = directory.path().join("books");
        tokio::fs::create_dir_all(&incoming).await.unwrap();
        tokio::fs::create_dir_all(&root).await.unwrap();
        let created: Value = call(Method::POST, "/integrations".into(), json!({"kind":"sabnzbd","name":"Books downloader","base_url":format!("{boundary_origin}/downloader"),"secret":"test-downloader-key","options":{"download_path":{"remote_root":"/downloads","local_root":incoming}}})).await.unwrap().json().await.unwrap();
        let downloader = created["id"].as_str().unwrap().to_owned();
        let library: Value = call(Method::POST, "/libraries".into(), json!({"name":"Books","roots":[{"folder":root}]})).await.unwrap().json().await.unwrap();
        let root = root.join("Books").join("Books");
        let library_id: Uuid = library["id"].as_str().unwrap().parse().unwrap();
        sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
        let request = Uuid::new_v4();
        let source = json!({"provider":"openlibrary","reference":{"entity":"work","id":"OL893415W","locale":"en"},"fields":{"title":"Dune","author":"Frank Herbert","authors":["Frank Herbert"],"year":1965,"edition_titles":{"de":"Der Wüstenplanet","en":"Dune"}},"external_ids":{"openlibrary:work":{"entity":"work","id":"OL893415W"}},"fetched_at":chrono::Utc::now(),"attribution":"Open Library"});
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,provider,external_id,status,source_metadata,languages) VALUES($1,$2,'book','Dune','openlibrary','OL893415W','monitoring',$3,ARRAY['de','en'])").bind(request).bind(profile).bind(source).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)").bind(request).bind(profile).execute(&state.db).await.unwrap();
        let monitor = call(Method::PUT, format!("/requests/{request}/search-monitor"), json!({"generation":null,"enabled":true,"interval_seconds":300,"automatic":{"downloader_id":downloader,"category":"books"}})).await.unwrap();
        assert_eq!(monitor.status(), 200, "{}", monitor.text().await.unwrap());
        let mut imported = Vec::new();
        for round in 0..2 {
            run_kind(&state, "release_search").await;
            let judged: Vec<(String, bool, Value)> = sqlx::query_as("SELECT c.release->>'title',(c.assessment->>'eligible')::boolean,c.assessment FROM release_candidates c WHERE c.search_id=(SELECT id FROM release_searches WHERE request_id=$1 ORDER BY created_at DESC LIMIT 1) ORDER BY 1").bind(request).fetch_all(&state.db).await.unwrap();
            assert_eq!(
                judged
                    .iter()
                    .filter(|(_, eligible, assessment)| *eligible
                        && assessment["review_required"] == false)
                    .count(),
                2 - round,
                "{judged:?}"
            );
            run_kind(&state, "automatic_acquire").await;
            let staged: (String, Option<String>) = sqlx::query_as("SELECT state,error_code FROM automatic_acquisitions WHERE request_id=$1 ORDER BY created_at DESC LIMIT 1").bind(request).fetch_one(&state.db).await.unwrap();
            assert_eq!(staged.1, None, "round {round}: {staged:?}");
            run_kind(&state, "download_submit").await;
            let (acquisition, languages): (Uuid, Value) = sqlx::query_as("SELECT a.id,c.assessment->'traits'->'languages' FROM acquisitions a JOIN release_candidates c ON c.id=a.release_id WHERE a.request_id=$1 AND a.status<>'imported'").bind(request).fetch_one(&state.db).await.unwrap();
            let language = languages[0].as_str().unwrap().to_owned();
            let folder = format!("foxytail-{acquisition}");
            tokio::fs::create_dir_all(incoming.join(&folder)).await.unwrap();
            epub(&incoming.join(&folder).join(format!("Frank.Herbert-{language}.epub")));
            sqlx::query("UPDATE acquisitions SET status='validating',source_directory=$2,library_id=$3 WHERE id=$1").bind(acquisition).bind(format!("/downloads/{folder}")).bind(library_id).execute(&state.db).await.unwrap();
            sqlx::query("UPDATE requests SET status='validating' WHERE id=$1").bind(request).execute(&state.db).await.unwrap();
            media_server::acquisition_import::run(&state, acquisition).await.unwrap();
            let (status, reason): (String, Option<String>) = sqlx::query_as("SELECT status,reason FROM requests WHERE id=$1").bind(request).fetch_one(&state.db).await.unwrap();
            if round == 0 {
                assert_eq!((status.as_str(), reason.as_deref()), ("monitoring", Some("languages_pending")));
            } else {
                assert_eq!(status, "available");
            }
            imported.push(language);
        }
        imported.sort();
        assert_eq!(imported, ["de", "en"]);
        let target = root.join("Frank Herbert").join("Dune (1965)");
        assert!(target.join("Dune [de].epub").is_file());
        assert!(target.join("Dune [en].epub").is_file());
        let books: Value = call(Method::GET, "/books".into(), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(books["items"].as_array().unwrap().len(), 1, "{books}");
        assert_eq!(books["items"][0]["title"], "Dune");
        assert_eq!(books["items"][0]["languages"], json!(["de", "en"]));
        let detail: Value = call(Method::GET, format!("/requests/{request}"), Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(detail["request"]["languages"], json!(["de", "en"]));
        assert_eq!(detail["request"]["library_languages"], json!(["de", "en"]));
    })
    .catch_unwind()
    .await;
    fake.abort();
    drop(api);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
