#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use axum::{
    extract::{Query, State},
    http::header,
    response::IntoResponse,
    routing::get,
};
use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    future::IntoFuture,
    io::Write,
    path::Path,
    sync::{Arc, Mutex},
    time::Duration,
};
use uuid::Uuid;

struct Harness {
    state: AppState,
    origin: String,
    token: String,
    profile: Uuid,
    directory: tempfile::TempDir,
    schema: String,
    server: tokio::task::JoinHandle<Result<(), std::io::Error>>,
}

impl Harness {
    async fn start(name: &str) -> Self {
        dotenvy::dotenv().ok();
        let mut config = Config::load().unwrap();
        config.schema = format!("{name}_{}", Uuid::new_v4().simple());
        let schema = config.schema.clone();
        let directory = tempfile::tempdir().unwrap();
        config.data_root = directory.path().into();
        config.library_roots = vec![directory.path().into()];
        config.local_http = true;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        config.public_url = Some(origin.parse().unwrap());
        let state = media_server::connect(config, true).await.unwrap();
        let server = tokio::spawn(
            axum::serve(listener, media_server::router(state.clone()).unwrap()).into_future(),
        );
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: "assistant-owner".into(),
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
        let token = auth::new_session(&state, account, profile, "Assistant live test", false)
            .await
            .unwrap()
            .0;
        sqlx::query("UPDATE sessions SET settings_until=now()+interval '1 hour'")
            .execute(&state.db)
            .await
            .unwrap();
        Self {
            state,
            origin,
            token,
            profile,
            directory,
            schema,
            server,
        }
    }

    async fn call(&self, method: Method, route: &str, body: Value) -> Response {
        let builder = Client::new()
            .request(method, format!("{}{route}", self.origin))
            .bearer_auth(&self.token)
            .timeout(Duration::from_secs(60));
        let builder = if body.is_null() {
            builder
        } else {
            builder.json(&body)
        };
        builder.send().await.unwrap()
    }

    async fn get(&self, route: &str) -> Value {
        let response = self.call(Method::GET, route, Value::Null).await;
        assert_eq!(response.status(), 200, "{route}");
        response.json().await.unwrap()
    }

    async fn post(&self, route: &str, body: Value) -> Value {
        self.send(Method::POST, route, body).await
    }

    async fn send(&self, method: Method, route: &str, body: Value) -> Value {
        let response = self.call(method, route, body).await;
        let status = response.status();
        let text = response.text().await.unwrap();
        assert!(status.is_success(), "{route}: {status} {text}");
        serde_json::from_str(&text).unwrap_or(Value::Null)
    }

    async fn connect_openai(&self) {
        let key = std::env::var("OPENAI_API_KEY").expect("OPENAI_API_KEY is required");
        let overview = self
            .send(
                Method::PUT,
                "/api/v1/ai/settings/providers/openai/credential",
                json!({"apiKey": key}),
            )
            .await;
        let openai = overview["providers"]
            .as_array()
            .unwrap()
            .iter()
            .find(|provider| provider["provider"] == "openai")
            .unwrap();
        assert_eq!(openai["apiKey"], true, "{openai}");
        let models = self
            .get("/api/v1/ai/settings/providers/openai/models")
            .await;
        assert!(models["models"].as_array().unwrap().len() > 1, "{models}");
        let overview = self
            .send(
                Method::PUT,
                "/api/v1/ai/settings/tasks/assistant",
                json!({"provider": "openai", "model": "gpt-6.1-terra", "effort": "low"}),
            )
            .await;
        assert_eq!(overview["tasks"][0]["selection"]["model"], "gpt-6.1-terra");
    }

    async fn run_kind(&self, kind: &str) -> bool {
        sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'")
            .bind(kind)
            .execute(&self.state.db)
            .await
            .unwrap();
        let queued: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM jobs WHERE kind=$1 AND state='queued')",
        )
        .bind(kind)
        .fetch_one(&self.state.db)
        .await
        .unwrap();
        queued && job_dispatch::run_next(&self.state).await.unwrap()
    }

    async fn run_key(&self, key: &str) {
        let updated = sqlx::query("UPDATE jobs SET available_at=CASE WHEN idempotency_key=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'")
            .bind(key)
            .execute(&self.state.db)
            .await
            .unwrap()
            .rows_affected();
        assert!(updated > 0, "{key} is not queued");
        assert!(
            job_dispatch::run_next(&self.state).await.unwrap(),
            "{key} did not run"
        );
    }

    async fn runs(&self) -> Vec<Value> {
        self.get("/api/v1/ai/history").await["runs"]
            .as_array()
            .unwrap()
            .clone()
    }

    async fn finish(self, outcome: std::thread::Result<()>) {
        self.server.abort();
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "DROP SCHEMA {} CASCADE",
            self.schema
        )))
        .execute(&self.state.db)
        .await
        .unwrap();
        self.state.db.close().await;
        drop(self.directory);
        if let Err(panic) = outcome {
            std::panic::resume_unwind(panic);
        }
    }
}

type Searches = Arc<Mutex<Vec<String>>>;

fn release(guid: &str, title: &str, category: u32) -> String {
    format!(
        "<item><title>{title}</title><guid>{guid}</guid><n:attr name='category' value='{category}'/><n:attr name='size' value='1500000000'/></item>"
    )
}

async fn indexer(
    State(searches): State<Searches>,
    Query(query): Query<HashMap<String, String>>,
) -> axum::response::Response {
    let body = match query["t"].as_str() {
        "caps" => "<caps><limits max='100' default='50'/><searching><search available='yes' supportedParams='q'/><tv-search available='yes' supportedParams='q,season,ep'/><movie-search available='yes' supportedParams='q'/></searching><categories><category id='2000' name='Movies'/><category id='5000' name='TV'><subcat id='5070' name='Anime'/></category></categories></caps>".to_owned(),
        "tvsearch" | "search" => {
            let wanted = query.get("q").cloned().unwrap_or_default();
            searches.lock().unwrap().push(wanted.clone());
            let wanted = wanted.to_lowercase();
            let items = if wanted.contains("shingeki") {
                [
                    release("aot-1", "Shingeki.no.Kyojin.S01E01.1080p.BluRay.x264-GRP", 5070),
                    release("aot-2", "Shingeki.no.Kyojin.S01E02.1080p.BluRay.x264-GRP", 5070),
                ]
                .concat()
            } else if wanted.contains("attack on titan") {
                release("junior", "Attack.on.Titan.Junior.High.S01E01.1080p.WEB.H264-GRP", 5070)
            } else {
                String::new()
            };
            let total = items.matches("<item>").count();
            format!(
                "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='{total}'/>{items}</channel></rss>"
            )
        }
        function => panic!("Unexpected indexer function {function}"),
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

async fn search_now(harness: &Harness, request: Uuid) {
    sqlx::query("UPDATE request_search_monitors SET next_search_at=now() WHERE request_id=$1")
        .bind(request)
        .execute(&harness.state.db)
        .await
        .unwrap();
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis, a controlled Newznab boundary and a live OpenAI API key"]
async fn ai_finds_a_series_released_under_its_romanized_title() {
    let harness = Harness::start("assistant_names").await;
    let searches: Searches = Arc::default();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let boundary = format!("http://{}", listener.local_addr().unwrap());
    let router = axum::Router::new()
        .route("/indexer/api", get(indexer))
        .with_state(searches.clone());
    let fixture = tokio::spawn(axum::serve(listener, router).into_future());
    let outcome = std::panic::AssertUnwindSafe(async {
        harness.connect_openai().await;
        harness
            .post(
                "/api/v1/integrations",
                json!({"kind":"newznab","name":"Fixture indexer","baseUrl":format!("{boundary}/indexer"),"secret":"indexer-secret"}),
            )
            .await;
        let root = harness.directory.path().join("anime");
        tokio::fs::create_dir_all(&root).await.unwrap();
        harness
            .post(
                "/api/v1/libraries",
                json!({"name":"Anime","roots":[{"folder":root}]}),
            )
            .await;
        sqlx::query("UPDATE jobs SET state='done'")
            .execute(&harness.state.db)
            .await
            .unwrap();
        let request = Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,'anime','Attack on Titan','monitoring','{\"type\":\"title\"}',$3)")
            .bind(request)
            .bind(harness.profile)
            .bind(json!({
                "provider": "tmdb",
                "reference": {"entity": "tv", "id": "1429", "locale": "en-US"},
                "fields": {"title": "Attack on Titan", "original_title": "進撃の巨人", "original_language": "ja", "year": 2013, "seasons": [{"number": 1}]},
                "external_ids": {},
                "aliases": [],
                "fetched_at": chrono::Utc::now(),
                "attribution": "TMDB"
            }))
            .execute(&harness.state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO request_episodes(request_id,season,episode,air_date) VALUES($1,1,1,'2013-04-07'),($1,1,2,'2013-04-14')")
            .bind(request)
            .execute(&harness.state.db)
            .await
            .unwrap();
        let monitor = harness
            .call(
                Method::PUT,
                &format!("/api/v1/requests/{request}/search-monitor"),
                json!({"generation":null,"enabled":true,"intervalSeconds":3600,"automatic":true}),
            )
            .await;
        assert_eq!(monitor.status(), 200, "{}", monitor.text().await.unwrap());
        let mut cycles = 0;
        while !harness.run_kind("ai_release_names").await {
            search_now(&harness, request).await;
            assert!(harness.run_kind("release_search").await, "The search stopped without asking the AI");
            cycles += 1;
            assert!(cycles < 8, "The AI was never asked for other names");
        }
        let names: Vec<String> =
            sqlx::query_scalar("SELECT search_names FROM requests WHERE id=$1")
                .bind(request)
                .fetch_one(&harness.state.db)
                .await
                .unwrap();
        let runs = harness.runs().await;
        let lookup = runs
            .iter()
            .find(|run| run["task"] == "release_names")
            .expect("The release name lookup is in the history");
        eprintln!("AI names: {names:?}\nAI run: {lookup:#}");
        assert_eq!(lookup["result"], "names_found");
        assert!(
            names
                .iter()
                .any(|name| name.to_lowercase().contains("shingeki no kyojin")),
            "{names:?}"
        );
        assert!(!lookup["sources"].as_array().unwrap().is_empty(), "{lookup}");
        let mut chosen = None;
        for _ in 0..8 {
            chosen = sqlx::query_scalar::<_, String>("SELECT c.release->>'title' FROM automatic_acquisitions a JOIN release_candidates c ON c.id=a.release_id WHERE a.request_id=$1")
                .bind(request)
                .fetch_optional(&harness.state.db)
                .await
                .unwrap();
            search_now(&harness, request).await;
            if chosen.is_some() || !harness.run_kind("release_search").await {
                break;
            }
        }
        eprintln!("Searched for: {:?}", searches.lock().unwrap());
        let chosen = chosen.expect("A release was chosen after the AI found the other name");
        assert!(chosen.starts_with("Shingeki.no.Kyojin.S01E0"), "{chosen}");
        let history = harness
            .get(&format!("/api/v1/requests/{request}/release-searches"))
            .await;
        assert!(
            history
                .as_array()
                .unwrap()
                .iter()
                .any(|search| search["queries"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|query| query.as_str().unwrap().to_lowercase().contains("shingeki"))),
            "{history:#}"
        );
        let detail = harness.get(&format!("/api/v1/requests/{request}")).await;
        assert!(
            detail["request"]["assistant"]["summary"]
                .as_str()
                .unwrap()
                .starts_with("Searching for "),
            "{detail}"
        );
        assert!(!harness.run_kind("ai_release_names").await);
    })
    .catch_unwind()
    .await;
    fixture.abort();
    harness.finish(outcome).await;
}

async fn movie(state: &AppState, path: &Path, minutes: u32) {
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
                &format!("color=c=black:size=64x36:rate=1:duration={}", minutes * 60),
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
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

struct Download<'a> {
    title: &'a str,
    year: u32,
    runtime: u32,
    original: &'a str,
    release: &'a str,
    file: &'a str,
    minutes: u32,
    wanted: Option<(u32, u32)>,
}

async fn identity_review(
    harness: &Harness,
    indexer: Uuid,
    library: Uuid,
    download: &Download<'_>,
) -> (Uuid, Uuid) {
    let acquisition = Uuid::new_v4();
    let request = Uuid::new_v4();
    let source = harness
        .state
        .config
        .downloads_directory()
        .join(format!("foxytail-{acquisition}"));
    tokio::fs::create_dir_all(&source).await.unwrap();
    movie(
        &harness.state,
        &source.join(download.file),
        download.minutes,
    )
    .await;
    sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,'movie',$3,'validating','{\"type\":\"title\"}',$4)")
        .bind(request)
        .bind(harness.profile)
        .bind(download.title)
        .bind(json!({
            "provider": "tmdb",
            "reference": {"entity": "movie", "id": download.year.to_string(), "locale": "en-US"},
            "fields": {"title": download.title, "original_title": download.original, "year": download.year, "runtime": download.runtime},
            "external_ids": {},
            "aliases": [],
            "fetched_at": chrono::Utc::now(),
            "attribution": "TMDB"
        }))
        .execute(&harness.state.db)
        .await
        .unwrap();
    if let Some((resolution, fallback_resolution)) = download.wanted {
        sqlx::query("INSERT INTO request_search_monitors(request_id,generation,profile_id,indexer_id,policy,enabled,interval_seconds,next_search_at) VALUES($1,$2,$3,$4,$5,false,3600,now()+interval '1 hour')")
            .bind(request)
            .bind(Uuid::new_v4())
            .bind(harness.profile)
            .bind(indexer)
            .bind(json!({"resolution": resolution, "fallback_resolution": fallback_resolution}))
            .execute(&harness.state.db)
            .await
            .unwrap();
    }
    let search = Uuid::new_v4();
    sqlx::query("INSERT INTO release_searches(id,request_id,indexer_id,profile_id,policy,total) VALUES($1,$2,$3,$4,'{}',1)")
        .bind(search)
        .bind(request)
        .bind(indexer)
        .bind(harness.profile)
        .execute(&harness.state.db)
        .await
        .unwrap();
    let candidate = Uuid::new_v4();
    sqlx::query("INSERT INTO release_candidates(id,search_id,guid,release,assessment) VALUES($1,$2,'fixture',$3,'{\"eligible\":true,\"score\":100,\"reasons\":[]}')")
        .bind(candidate)
        .bind(search)
        .bind(json!({"title": download.release, "size": 4_000_000_000u64}))
        .execute(&harness.state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO acquisitions(id,request_id,library_id,fingerprint,download_id,status,source_directory,release_id) VALUES($1,$2,$3,$4,$4,'validating',$5,$6)")
        .bind(acquisition)
        .bind(request)
        .bind(library)
        .bind(acquisition.to_string())
        .bind(source.to_str().unwrap())
        .bind(candidate)
        .execute(&harness.state.db)
        .await
        .unwrap();
    jobs::enqueue(
        &harness.state,
        "acquisition_import",
        json!({"acquisition_id": acquisition, "library_id": library}),
        format!("acquisition_import:{acquisition}"),
    )
    .await
    .unwrap();
    harness
        .run_key(&format!("acquisition_import:{acquisition}"))
        .await;
    let detail = harness.get(&format!("/api/v1/requests/{request}")).await;
    assert_eq!(
        detail["request"]["reason"], "import_quality_check",
        "{detail}"
    );
    jobs::enqueue(
        &harness.state,
        "ai_import_review",
        json!({"acquisition_id": acquisition}),
        format!("ai_import_review:{acquisition}"),
    )
    .await
    .unwrap();
    harness
        .run_key(&format!("ai_import_review:{acquisition}"))
        .await;
    (request, acquisition)
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis, FFmpeg and a live OpenAI API key"]
async fn ai_imports_translated_movie_names_and_holds_other_movies() {
    let harness = Harness::start("assistant_imports").await;
    let outcome = std::panic::AssertUnwindSafe(async {
        harness.connect_openai().await;
        let root = harness.directory.path().join("movies");
        tokio::fs::create_dir_all(&root).await.unwrap();
        let root = tokio::fs::canonicalize(root).await.unwrap();
        let library = Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Movies') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library")
            .bind(library)
            .bind(root.to_str().unwrap())
            .execute(&harness.state.db)
            .await
            .unwrap();
        sqlx::query("UPDATE jobs SET state='done'")
            .execute(&harness.state.db)
            .await
            .unwrap();
        let indexer = Uuid::new_v4();
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,priority) VALUES($1,'newznab','Fixture indexer','https://indexer.example','sealed',1)")
            .bind(indexer)
            .execute(&harness.state.db)
            .await
            .unwrap();
        let (translated, translated_acquisition) = identity_review(
            &harness,
            indexer,
            library,
            &Download {
                title: "Spirited Away",
                year: 2001,
                runtime: 125,
                original: "千と千尋の神隠し",
                release: "Sen.to.Chihiro.no.Kamikakushi.2001.1080p.BluRay.x264-GRP",
                file: "sen.to.chihiro.no.kamikakushi.2001.1080p.mp4",
                minutes: 125,
                wanted: None,
            },
        )
        .await;
        let (other, _) = identity_review(
            &harness,
            indexer,
            library,
            &Download {
                title: "Alien 3",
                year: 1992,
                runtime: 114,
                original: "Alien³",
                release: "Aliens.1986.Special.Edition.1080p.BluRay.x264-GRP",
                file: "aliens.1986.special.edition.1080p.mp4",
                minutes: 154,
                wanted: None,
            },
        )
        .await;
        let (below_minimum, below_minimum_acquisition) = identity_review(
            &harness,
            indexer,
            library,
            &Download {
                title: "Night of the Living Dead",
                year: 1968,
                runtime: 96,
                original: "Night of the Living Dead",
                release: "Night.of.the.Living.Dead.1968.DVDRip.XviD-GRP",
                file: "night.of.the.living.dead.1968.dvdrip.xvid-grp.mp4",
                minutes: 96,
                wanted: Some((1080, 720)),
            },
        )
        .await;
        let runs = harness.runs().await;
        for run in &runs {
            eprintln!("AI run: {run:#}");
        }
        let result = |request: Uuid| {
            runs.iter()
                .find(|run| run["requestId"] == request.to_string())
                .map(|run| run["result"].clone())
        };
        assert_eq!(result(translated), Some(json!("imported")));
        assert_eq!(result(other), Some(json!("review")));
        assert_eq!(result(below_minimum), Some(json!("imported")));
        harness
            .run_key(&format!("acquisition_import:{translated_acquisition}"))
            .await;
        let imported = harness.get(&format!("/api/v1/requests/{translated}")).await;
        assert_eq!(imported["request"]["status"], "available", "{imported}");
        harness
            .run_key(&format!("acquisition_import:{below_minimum_acquisition}"))
            .await;
        let kept = harness.get(&format!("/api/v1/requests/{below_minimum}")).await;
        assert_eq!(kept["request"]["status"], "available", "{kept}");
        let held = harness.get(&format!("/api/v1/requests/{other}")).await;
        assert_eq!(held["request"]["reason"], "import_identity_review", "{held}");
        assert!(
            held["request"]["assistant"]["summary"]
                .as_str()
                .unwrap()
                .contains("Aliens"),
            "{held}"
        );
    })
    .catch_unwind()
    .await;
    harness.finish(outcome).await;
}

fn epub(path: &Path) {
    let package = r##"<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:uuid:5f1c3a1e-7d3a-4e8f-9a7b-1f2e3d4c5b6a</dc:identifier>
    <dc:title>Pride and Prejudice</dc:title>
    <dc:creator>Jane Austen</dc:creator>
    <dc:language>en</dc:language>
    <dc:date>1813</dc:date>
  </metadata>
  <manifest>
    <item id="one" href="one.xhtml" media-type="application/xhtml+xml"/>
    <item id="two" href="two.xhtml" media-type="application/xhtml+xml"/>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
  </manifest>
  <spine><itemref idref="one"/><itemref idref="two"/></spine>
</package>"##;
    let one = r#"<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter 1</title></head><body><h1>Chapter 1</h1><p>It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.</p><p>However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.</p><p>"My dear Mr. Bennet," said his lady to him one day, "have you heard that Netherfield Park is let at last?"</p><p>Mr. Bennet replied that he had not.</p><p>"Why, my dear, you must know, Mrs. Long says that Netherfield is taken by a young man of large fortune from the north of England; that he came down on Monday in a chaise and four to see the place, and was so much delighted with it, that he agreed with Mr. Morris immediately; that he is to take possession before Michaelmas, and some of his servants are to be in the house by the end of next week."</p><p>"What is his name?"</p><p>"Bingley."</p><p>"Is he married or single?"</p><p>"Oh! Single, my dear, to be sure! A single man of large fortune; four or five thousand a year. What a fine thing for our girls!"</p></body></html>"#;
    let two = r#"<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Chapter 2</title></head><body><h1>Chapter 2</h1><p>Mr. Bennet was among the earliest of those who waited on Mr. Bingley. He had always intended to visit him, though to the last always assuring his wife that he should not go; and till the evening after the visit was paid she had no knowledge of it.</p><p>It was then disclosed in the following manner. Observing his second daughter employed in trimming a hat, he suddenly addressed her with, "I hope Mr. Bingley will like it, Lizzy."</p></body></html>"#;
    let nav = r#"<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="one.xhtml">Chapter 1</a></li><li><a href="two.xhtml">Chapter 2</a></li></ol></nav></body></html>"#;
    let mut writer = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let options =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for (name, bytes) in [
        ("mimetype", b"application/epub+zip".as_slice()),
        ("META-INF/container.xml", br#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#.as_slice()),
        ("OEBPS/content.opf", package.as_bytes()),
        ("OEBPS/one.xhtml", one.as_bytes()),
        ("OEBPS/two.xhtml", two.as_bytes()),
        ("OEBPS/nav.xhtml", nav.as_bytes()),
    ] {
        writer.start_file(name, options).unwrap();
        writer.write_all(bytes).unwrap();
    }
    writer.finish().unwrap();
}

async fn ask(harness: &Harness, book: &str, body: Value) -> Value {
    let route = format!("/api/v1/books/{book}/questions");
    let mut answer = harness.post(&route, body).await;
    for _ in 0..240 {
        if matches!(answer["state"].as_str(), Some("done" | "failed")) {
            return answer;
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
        answer = harness
            .get(&format!("{route}/{}", answer["id"].as_str().unwrap()))
            .await;
    }
    panic!("No answer: {answer}");
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and a live OpenAI API key"]
async fn reader_explains_translates_and_summarizes_without_spoilers() {
    let harness = Harness::start("assistant_reader").await;
    let worker_state = harness.state.clone();
    let worker =
        tokio::spawn(async move { media_server::books::assistant::run(&worker_state).await });
    let outcome = std::panic::AssertUnwindSafe(async {
        let reading = harness.directory.path().join("reading");
        let books = reading.join("Books").join("Books");
        tokio::fs::create_dir_all(&books).await.unwrap();
        epub(&books.join("Pride and Prejudice.epub"));
        let library = harness
            .post(
                "/api/v1/libraries",
                json!({"name":"Reading","roots":[{"folder":reading}]}),
            )
            .await;
        jobs::scan_library(&harness.state, library["id"].as_str().unwrap().parse().unwrap())
            .await
            .unwrap();
        let listed = harness.get("/api/v1/books").await;
        let book = listed["items"][0]["id"].as_str().unwrap().to_owned();
        let detail = harness.get(&format!("/api/v1/books/{book}")).await;
        let file = detail["files"][0]["id"].as_str().unwrap().to_owned();
        let unavailable = harness
            .call(
                Method::POST,
                &format!("/api/v1/books/{book}/questions"),
                json!({"file":file,"task":"explain","language":"en","text":"Michaelmas"}),
            )
            .await;
        assert_eq!(unavailable.status(), 409);
        harness.connect_openai().await;
        let passage = "Why, my dear, you must know, Mrs. Long says that Netherfield is taken by a young man of large fortune from the north of England; that he came down on Monday in a chaise and four to see the place, and was so much delighted with it, that he agreed with Mr. Morris immediately; that he is to take possession before Michaelmas, and some of his servants are to be in the house by the end of next week.";
        let explained = ask(
            &harness,
            &book,
            json!({"file":file,"task":"explain","language":"en","text":"Michaelmas","context":passage}),
        )
        .await;
        eprintln!("Explain: {explained:#}");
        assert_eq!(explained["state"], "done", "{explained}");
        assert!(explained["answer"]["meaning"].as_str().unwrap().to_lowercase().contains("michael"));
        let carriage = ask(
            &harness,
            &book,
            json!({"file":file,"task":"explain","language":"de-DE","text":"chaise and four","context":passage}),
        )
        .await;
        eprintln!("Explain in German: {carriage:#}");
        assert_eq!(carriage["state"], "done", "{carriage}");
        assert_eq!(carriage["answer"]["kind"], "phrase");
        assert!(
            carriage["answer"]["alternatives"]
                .as_array()
                .unwrap()
                .iter()
                .all(|alternative| alternative.as_str().unwrap().is_ascii()),
            "{carriage}"
        );
        let translated = ask(
            &harness,
            &book,
            json!({"file":file,"task":"translate","language":"de","text":"It is a truth universally acknowledged","context":"It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife."}),
        )
        .await;
        eprintln!("Translate: {translated:#}");
        assert_eq!(translated["answer"]["sourceLanguage"], "en");
        assert!(translated["answer"]["translation"].as_str().unwrap().to_lowercase().contains("wahrheit"));
        let again = harness
            .post(
                &format!("/api/v1/books/{book}/questions"),
                json!({"file":file,"task":"translate","language":"de","text":"It is a truth universally acknowledged","context":"It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife."}),
            )
            .await;
        assert_eq!(again["id"], translated["id"]);
        assert_eq!(again["state"], "done");
        let recap = ask(
            &harness,
            &book,
            json!({"file":file,"task":"recap","language":"en","fraction":0.8}),
        )
        .await;
        eprintln!("Recap: {recap:#}");
        assert!(recap["answer"]["text"].as_str().unwrap().contains("Bingley"));
        let spoiler = ask(
            &harness,
            &book,
            json!({"file":file,"task":"question","language":"en","fraction":0.4,"question":"Did Mr. Bennet visit Mr. Bingley?"}),
        )
        .await;
        eprintln!("Question before the answer is in the text: {spoiler:#}");
        let answered = ask(
            &harness,
            &book,
            json!({"file":file,"task":"question","language":"en","fraction":1.0,"question":"Did Mr. Bennet visit Mr. Bingley?"}),
        )
        .await;
        eprintln!("Question after reading it: {answered:#}");
        assert!(answered["answer"]["text"].as_str().unwrap().to_lowercase().contains("yes")
            || answered["answer"]["text"].as_str().unwrap().to_lowercase().contains("visit"));
        let runs = harness.runs().await;
        let first = runs.last().unwrap();
        eprintln!("First reader run: {first:#}");
        assert_eq!(first["attempts"][0]["provider"], "openai");
        assert_eq!(first["attempts"][0]["status"], "answered");
        assert!(runs.iter().all(|run| run["state"] == "answered"), "{runs:#?}");
        assert_eq!(runs.len(), 6);
    })
    .catch_unwind()
    .await;
    worker.abort();
    harness.finish(outcome).await;
}

async fn library_movie(
    harness: &Harness,
    library: Uuid,
    tmdb: &str,
    title: &str,
    year: i32,
) -> Uuid {
    let (movie, item, edition) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
    sqlx::query(
        "INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie',$3,lower($3))",
    )
    .bind(item)
    .bind(library)
    .bind(title)
    .execute(&harness.state.db)
    .await
    .unwrap();
    sqlx::query("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title,year,external_ids) VALUES($1,$2,$3,$3,lower($3),$4,$5)")
        .bind(movie).bind(library).bind(title).bind(year)
        .bind(json!({"tmdb:movie":{"id":tmdb,"entity":"movie","locale":"en-US"}}))
        .execute(&harness.state.db).await.unwrap();
    sqlx::query("INSERT INTO movie_editions(id,movie_id,library_id,identity_key) VALUES($1,$2,$3,'default')")
        .bind(edition).bind(movie).bind(library).execute(&harness.state.db).await.unwrap();
    sqlx::query(
        "INSERT INTO movie_items(item_id,library_id,movie_id,edition_id) VALUES($1,$2,$3,$4)",
    )
    .bind(item)
    .bind(library)
    .bind(movie)
    .bind(edition)
    .execute(&harness.state.db)
    .await
    .unwrap();
    item
}

async fn recommend(harness: &Harness, body: Value) -> Value {
    let mut answer = harness.post("/api/v1/recommendations", body).await;
    for _ in 0..240 {
        if answer["state"] != "running" {
            break;
        }
        tokio::time::sleep(Duration::from_secs(1)).await;
        answer = harness
            .get(&format!(
                "/api/v1/recommendations/{}",
                answer["id"].as_str().unwrap()
            ))
            .await;
    }
    assert_eq!(answer["state"], "done", "{answer}");
    answer["answer"].clone()
}

fn titles(answer: &Value) -> Vec<String> {
    answer["picks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|pick| pick["title"].as_str().unwrap().to_lowercase())
        .collect()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis, TMDB and a live OpenAI API key"]
async fn recommendations_prefer_the_library_skip_watched_titles_and_refine() {
    let harness = Harness::start("assistant_recommend").await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let library = Uuid::new_v4();
        sqlx::query("INSERT INTO libraries(id,name) VALUES($1,'Films')")
            .bind(library).execute(&harness.state.db).await.unwrap();
        library_movie(&harness, library, "27205", "Inception", 2010).await;
        let watched = library_movie(&harness, library, "157336", "Interstellar", 2014).await;
        let favorite = library_movie(&harness, library, "603", "The Matrix", 1999).await;
        library_movie(&harness, library, "8587", "The Lion King", 1994).await;
        library_movie(&harness, library, "313369", "La La Land", 2016).await;
        sqlx::query("INSERT INTO progress(profile_id,item_id,watched) VALUES($1,$2,true)")
            .bind(harness.profile).bind(watched).execute(&harness.state.db).await.unwrap();
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)")
            .bind(harness.profile).bind(favorite).execute(&harness.state.db).await.unwrap();
        let request = json!({"question":"A mind-bending science fiction movie for tonight","language":"en","kind":"movie","previous":[]});
        let unavailable = harness.call(Method::POST, "/api/v1/recommendations", request.clone()).await;
        assert_eq!(unavailable.status(), 409);
        harness.connect_openai().await;
        let first = recommend(&harness, request.clone()).await;
        let picked = titles(&first);
        println!("first: {picked:?}\n{first}");
        assert!(picked.iter().any(|title| title == "inception"), "{first}");
        assert!(!picked.iter().any(|title| title == "interstellar"), "{first}");
        let inception = first["picks"].as_array().unwrap().iter().find(|pick| pick["title"].as_str().unwrap().eq_ignore_ascii_case("inception")).unwrap();
        assert_eq!(inception["movie"]["title"], "Inception", "{inception}");
        assert!(first["picks"].as_array().unwrap().iter().all(|pick| pick["kind"] == "movie" && !pick["reason"].as_str().unwrap().is_empty()));
        assert!(first["picks"].as_array().unwrap().iter().any(|pick| pick["discover"]["id"].is_string()), "{first}");
        assert_eq!(recommend(&harness, request).await["picks"], first["picks"]);
        let refined = recommend(&harness, json!({
            "question":"Something lighter and funnier, a series this time",
            "language":"de-DE",
            "kind":"series",
            "previous":[{"question":"A mind-bending science fiction movie for tonight","titles":first["picks"].as_array().unwrap().iter().map(|pick| pick["title"].clone()).collect::<Vec<_>>()}],
        })).await;
        println!("refined: {:?}\n{refined}", titles(&refined));
        assert!(refined["picks"].as_array().unwrap().iter().all(|pick| pick["kind"] == "series"), "{refined}");
        assert!(titles(&refined).iter().all(|title| !picked.contains(title)), "{refined}");
        let runs = harness.runs().await;
        assert!(runs.iter().any(|run| run["task"] == "recommendations" && run["state"] == "answered"), "{runs:?}");
    })
    .catch_unwind()
    .await;
    harness.finish(outcome).await;
}
