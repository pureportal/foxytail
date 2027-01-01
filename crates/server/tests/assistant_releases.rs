#[path = "support/assistant.rs"]
mod assistant;
#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use assistant::Harness;
use axum::{
    Json,
    extract::{Query, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use futures_util::FutureExt;
use media_server::jobs;
use reqwest::Method;
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    future::IntoFuture,
    sync::{Arc, Mutex},
    time::Duration,
};
use uuid::Uuid;

const BOOK: &str = "Mara.Linden-Lantern.Habits.Small.Lights.Steady.Evenings.EPUB-GRP";
const SUMMARY: &str = "Summary.of.Mara.Lindens.Lantern.Habits.by.Pocket.Notes.EPUB-GRP";
const TRANSLATION: &str = "Mara.Linden-Die.1.Laternen.Methode.GERMAN.EPUB-GRP";

#[derive(Default)]
struct World {
    releases: Vec<&'static str>,
    refusal: Option<StatusCode>,
    questions: Vec<Value>,
}

type Shared = Arc<Mutex<World>>;

async fn indexer(
    State(world): State<Shared>,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    let body = match query["t"].as_str() {
        "caps" => "<caps><limits max='100' default='50'/><searching><search available='yes' supportedParams='q'/><book-search available='yes' supportedParams='title,author'/></searching><categories><category id='7000' name='Books'><subcat id='7020' name='EBook'/></category></categories></caps>".to_owned(),
        "book" | "search" => {
            let releases = world.lock().unwrap().releases.clone();
            let items: String = releases
                .iter()
                .enumerate()
                .map(|(guid, title)| format!("<item><title>{title}</title><guid>{guid}</guid><n:attr name='size' value='2048000'/><n:attr name='category' value='7020'/></item>"))
                .collect();
            format!(
                "<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='{}'/>{items}</channel></rss>",
                releases.len()
            )
        }
        function => panic!("Unexpected indexer function {function}"),
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

fn answer(evidence: &Value) -> Value {
    if let Some(releases) = evidence["releases"].as_array() {
        let verdicts: Vec<Value> = releases
            .iter()
            .map(|release| {
                let summary = release["name"].as_str().unwrap().starts_with("Summary");
                json!({"release_number": release["number"], "verdict": if summary { "different" } else { "same" }})
            })
            .collect();
        return json!({"releases": verdicts, "reason": "One release is only a summary.", "sources": []});
    }
    if let Some(episodes) = evidence["episodes_requested"].as_array() {
        let first = episodes
            .iter()
            .find(|episode| episode["number"] == 1)
            .unwrap();
        return json!({"verdict": "same", "quality": "fine", "files": [{"file_index": 0, "episode_indexes": [first["episode_index"]]}], "reason": "It is the first episode.", "sources": []});
    }
    if evidence["files"].is_array() {
        return json!({"verdict": "different", "quality": "fine", "file_index": 0, "reason": "It is another film.", "sources": []});
    }
    let matching: Vec<&Value> = evidence["releases_found"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|release| release["title"] == TRANSLATION)
        .map(|release| &release["number"])
        .collect();
    json!({"matching_releases": matching, "names": [], "next_search_in_hours": 72, "reason": "It is the German edition.", "sources": []})
}

async fn responses(State(world): State<Shared>, Json(body): Json<Value>) -> Response {
    let mut world = world.lock().unwrap();
    if let Some(status) = world.refusal {
        return (
            status,
            Json(json!({"error": {"message": "The model `gpt-6.1-terra` does not exist."}})),
        )
            .into_response();
    }
    let evidence: Value =
        serde_json::from_str(body["input"][0]["content"][0]["text"].as_str().unwrap()).unwrap();
    let text = answer(&evidence).to_string();
    world.questions.push(evidence);
    let completed = json!({
        "type": "response.completed",
        "response": {
            "status": "completed",
            "model": body["model"],
            "output": [{"type": "message", "content": [{"type": "output_text", "text": text, "annotations": []}]}],
        },
    });
    (
        [(header::CONTENT_TYPE, "text/event-stream")],
        format!("event: response.completed\ndata: {completed}\n\n"),
    )
        .into_response()
}

struct Case {
    harness: Harness,
    world: Shared,
    boundary: String,
    fixture: tokio::task::JoinHandle<Result<(), std::io::Error>>,
    request: Uuid,
}

impl Case {
    async fn start(releases: &[&'static str], languages: &[&str]) -> Self {
        let harness = Harness::start("assistant_releases").await;
        let world = Arc::new(Mutex::new(World {
            releases: releases.to_vec(),
            ..World::default()
        }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let boundary = format!("http://{}", listener.local_addr().unwrap());
        let router = axum::Router::new()
            .route("/indexer/api", get(indexer))
            .route(
                "/ai/models",
                get(async || Json(json!({"data": [{"id": "gpt-6.1-terra"}]}))),
            )
            .route("/ai/responses", post(responses))
            .with_state(world.clone());
        let fixture = tokio::spawn(axum::serve(listener, router).into_future());
        harness
            .post(
                "/api/v1/integrations",
                json!({"kind":"newznab","name":"Fixture indexer","baseUrl":format!("{boundary}/indexer"),"secret":"indexer-secret"}),
            )
            .await;
        let root = harness.directory.path().join("books");
        tokio::fs::create_dir_all(&root).await.unwrap();
        harness
            .post(
                "/api/v1/libraries",
                json!({"name":"Books","roots":[{"folder":root}]}),
            )
            .await;
        sqlx::query("UPDATE jobs SET state='done'")
            .execute(&harness.state.db)
            .await
            .unwrap();
        let request = Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,scope,languages,source_metadata) VALUES($1,$2,'book','Lantern Habits','monitoring','{\"type\":\"title\"}',$3,$4)")
            .bind(request)
            .bind(harness.profile)
            .bind(languages)
            .bind(json!({
                "provider": "openlibrary",
                "reference": {"entity": "work", "id": "OL1000001W", "locale": "en"},
                "fields": {"title": "Lantern Habits", "author": "Mara Linden", "authors": ["Mara Linden"], "year": 2016},
                "external_ids": {},
                "aliases": [],
                "fetched_at": chrono::Utc::now(),
                "attribution": "Open Library"
            }))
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
        Self {
            harness,
            world,
            boundary,
            fixture,
            request,
        }
    }

    async fn sign_in(&self) {
        self.harness
            .send(
                Method::PUT,
                "/api/v1/ai/settings/providers/openai/credential",
                json!({"apiKey": "fixture-key", "baseUrl": format!("{}/ai", self.boundary)}),
            )
            .await;
    }

    async fn choose_model(&self) {
        self.harness
            .send(
                Method::PUT,
                "/api/v1/ai/settings/tasks/assistant",
                json!({"provider": "openai", "model": "gpt-6.1-terra", "effort": "low"}),
            )
            .await;
    }

    async fn search(&self) -> Value {
        sqlx::query("UPDATE request_search_monitors SET next_search_at=now() WHERE request_id=$1")
            .bind(self.request)
            .execute(&self.harness.state.db)
            .await
            .unwrap();
        assert!(self.harness.run_kind("release_search").await);
        self.progress().await
    }

    async fn signed_out(&self) -> Value {
        self.harness.get("/api/v1/ai").await["signed_out"].clone()
    }

    async fn resumed(&self) {
        tokio::time::timeout(Duration::from_secs(10), async {
            while self.progress().await != "automatic_identity_check" {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("the waiting check resumes without another search");
    }

    async fn progress(&self) -> Value {
        self.harness
            .get(&format!("/api/v1/requests/{}", self.request))
            .await["request"]["activity"]["monitorError"]
            .clone()
    }

    async fn hold_import(&self) -> String {
        let db = &self.harness.state.db;
        let (request, acquisition) = (Uuid::new_v4(), Uuid::new_v4());
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,reason,scope) VALUES($1,$2,'movie','Lantern Dancer','needs_attention','import_identity_review','{\"type\":\"title\"}')")
            .bind(request)
            .bind(self.harness.profile)
            .execute(db)
            .await
            .unwrap();
        let history: i64 = sqlx::query_scalar("INSERT INTO request_history(request_id,status,reason) VALUES($1,'needs_attention','import_identity_review') RETURNING id")
            .bind(request)
            .fetch_one(db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,fingerprint,download_id,status,details) VALUES($1,$2,$3,$3,'needs_attention',$4)")
            .bind(acquisition)
            .bind(request)
            .bind(acquisition.to_string())
            .bind(json!({"import_manifest": [{
                "path": "Laternentanz.mkv",
                "size": 4_000_000_000_u64,
                "claims": {"title": null, "external_ids": {}, "season": null, "episodes": [], "absolute_episodes": [], "disc": null, "track": null, "duration": 5400.0},
                "streams": []
            }]}))
            .execute(db)
            .await
            .unwrap();
        let key = format!("ai_import_review:{acquisition}:{history}");
        jobs::enqueue(
            &self.harness.state,
            "ai_import_review",
            json!({"acquisition_id": acquisition}),
            key.clone(),
        )
        .await
        .unwrap();
        key
    }

    async fn download_episode(&self) -> Uuid {
        let state = &self.harness.state;
        let root = self.harness.directory.path().join("anime");
        tokio::fs::create_dir_all(&root).await.unwrap();
        let root = tokio::fs::canonicalize(root).await.unwrap();
        let (request, acquisition, library) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Anime') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'anime',$2,'series/anime',$2 FROM library")
            .bind(library)
            .bind(root.to_str().unwrap())
            .execute(&state.db)
            .await
            .unwrap();
        let source = state
            .config
            .downloads_directory()
            .join(format!("foxytail-{acquisition}"));
        tokio::fs::create_dir_all(&source).await.unwrap();
        let recorded = tokio::process::Command::new(&state.config.ffmpeg)
            .args(["-loglevel", "error", "-f", "lavfi", "-i"])
            .arg("testsrc2=size=128x72:rate=10:duration=1")
            .args(["-c:v", "libx264", "-pix_fmt", "yuv420p"])
            .arg(source.join("blog.Laternen.no.Odori.01.1920x1080..mp4"))
            .status()
            .await
            .unwrap();
        assert!(recorded.success());
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,'anime','Lantern Parade','validating','{\"type\":\"title\"}',$3)")
            .bind(request)
            .bind(self.harness.profile)
            .bind(json!({
                "provider": "anilist",
                "reference": {"entity": "anime", "id": "7002", "locale": "en-US"},
                "fields": {"title": "Lantern Parade"},
                "external_ids": {"anilist:anime": {"entity": "anime", "id": "7002"}},
                "fetched_at": chrono::Utc::now(),
                "attribution": "AniList"
            }))
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO request_episodes(request_id,season,episode) VALUES($1,0,1),($1,0,2)",
        )
        .bind(request)
        .execute(&state.db)
        .await
        .unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,library_id,fingerprint,download_id,status,source_directory) VALUES($1,$2,$3,$4,$4,'validating',$5)")
            .bind(acquisition)
            .bind(request)
            .bind(library)
            .bind(acquisition.to_string())
            .bind(source.to_str().unwrap())
            .execute(&state.db)
            .await
            .unwrap();
        jobs::enqueue(
            state,
            "acquisition_import",
            json!({"acquisition_id": acquisition, "library_id": library}),
            format!("acquisition_import:{acquisition}"),
        )
        .await
        .unwrap();
        request
    }

    async fn reason(&self, request: Uuid) -> Value {
        self.harness
            .get(&format!("/api/v1/requests/{request}"))
            .await["request"]["reason"]
            .clone()
    }

    async fn imported_episodes(&self, request: Uuid) -> Vec<i32> {
        sqlx::query_scalar("SELECT episode FROM request_episode_items WHERE request_id=$1 AND item_id IS NOT NULL ORDER BY episode")
            .bind(request)
            .fetch_all(&self.harness.state.db)
            .await
            .unwrap()
    }

    async fn job_queued(&self, key: &str) -> bool {
        sqlx::query_scalar("SELECT state='queued' FROM jobs WHERE idempotency_key=$1")
            .bind(key)
            .fetch_one(&self.harness.state.db)
            .await
            .unwrap()
    }

    async fn chosen(&self) -> Vec<String> {
        sqlx::query_scalar("SELECT c.release->>'title' FROM automatic_acquisitions a JOIN release_candidates c ON c.id=a.release_id WHERE a.request_id=$1")
            .bind(self.request)
            .fetch_all(&self.harness.state.db)
            .await
            .unwrap()
    }

    async fn reasons(&self, title: &str) -> Vec<String> {
        sqlx::query_scalar("SELECT ARRAY(SELECT jsonb_array_elements_text(c.assessment->'reasons')) FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.request_id=$1 AND c.release->>'title'=$2 ORDER BY s.created_at DESC LIMIT 1")
            .bind(self.request)
            .bind(title)
            .fetch_one(&self.harness.state.db)
            .await
            .unwrap()
    }

    async fn finish(self, outcome: std::thread::Result<()>) {
        self.fixture.abort();
        self.harness.finish(outcome).await;
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled Newznab/AI HTTP boundaries; needs PUREPORTAL_AI_PRIVATE_NETWORK=enabled"]
async fn ai_chooses_between_unclear_releases_and_a_missing_connection_is_shown() {
    let case = Case::start(&[SUMMARY, BOOK], &["en", "de"]).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        assert_eq!(case.search().await, "assistant_unavailable");
        assert_eq!(case.signed_out().await, false);

        case.choose_model().await;
        assert_eq!(case.signed_out().await, true);
        case.resumed().await;
        assert!(case.harness.run_kind("ai_release_identity").await);
        assert_eq!(case.progress().await, "assistant_unavailable");

        case.sign_in().await;
        assert_eq!(case.signed_out().await, false);
        case.resumed().await;

        for (status, progress, attempt) in [
            (
                StatusCode::UNAUTHORIZED,
                "assistant_unavailable",
                "signed_out",
            ),
            (StatusCode::PAYMENT_REQUIRED, "assistant_limited", "limited"),
            (StatusCode::NOT_FOUND, "assistant_unavailable", "failed"),
        ] {
            case.world.lock().unwrap().refusal = Some(status);
            assert_eq!(case.search().await, "automatic_identity_check", "{status}");
            assert!(case.harness.run_kind("ai_release_identity").await);
            assert_eq!(case.progress().await, progress, "{status}");
            let runs = case.harness.runs().await;
            assert_eq!(runs[0]["attempts"][0]["status"], attempt, "{runs:?}");
        }
        assert!(case.chosen().await.is_empty());

        case.world.lock().unwrap().refusal = None;
        assert_eq!(case.search().await, "automatic_identity_check");
        assert!(case.harness.run_kind("ai_release_identity").await);
        assert!(case.harness.run_kind("release_search").await);
        assert_eq!(case.chosen().await, [BOOK]);
        assert!(
            case.reasons(SUMMARY)
                .await
                .contains(&"identity_rejected_by_assistant".to_owned())
        );
        assert_eq!(case.world.lock().unwrap().questions.len(), 1);
    })
    .catch_unwind()
    .await;
    case.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled Newznab/AI HTTP boundaries; needs PUREPORTAL_AI_PRIVATE_NETWORK=enabled"]
async fn ai_accepts_a_release_that_was_rejected_for_its_name() {
    let case = Case::start(&[TRANSLATION], &["de"]).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        case.sign_in().await;
        case.choose_model().await;
        assert_eq!(case.search().await, Value::Null);
        assert!(
            case.reasons(TRANSLATION)
                .await
                .contains(&"title_mismatch".to_owned())
        );
        assert!(case.harness.run_kind("ai_release_names").await);
        assert!(case.harness.run_kind("release_search").await);
        assert_eq!(case.chosen().await, [TRANSLATION]);
        assert!(
            case.reasons(TRANSLATION)
                .await
                .contains(&"identity_confirmed_by_assistant".to_owned())
        );
        let runs = case.harness.runs().await;
        assert_eq!(runs[0]["result"], "retried", "{runs:?}");
    })
    .catch_unwind()
    .await;
    case.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled Newznab/AI HTTP boundaries; needs PUREPORTAL_AI_PRIVATE_NETWORK=enabled"]
async fn ai_checks_a_held_import_again_once_it_is_connected() {
    let case = Case::start(&[], &["en"]).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        case.choose_model().await;
        let job = case.hold_import().await;
        assert!(case.harness.run_kind("ai_import_review").await);
        let runs = case.harness.runs().await;
        assert_eq!(runs[0]["attempts"][0]["status"], "signed_out", "{runs:?}");
        assert!(!case.job_queued(&job).await);

        case.sign_in().await;
        tokio::time::timeout(Duration::from_secs(10), async {
            while !case.job_queued(&job).await {
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        })
        .await
        .expect("the held import is checked again");
        assert!(case.harness.run_kind("ai_import_review").await);
        let runs = case.harness.runs().await;
        assert_eq!(runs[0]["attempts"][0]["status"], "answered", "{runs:?}");
        assert_eq!(runs[0]["summary"], "It is another film.");
    })
    .catch_unwind()
    .await;
    case.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis, FFmpeg and controlled Newznab/AI HTTP boundaries; needs PUREPORTAL_AI_PRIVATE_NETWORK=enabled"]
async fn ai_decides_held_downloads_once_the_server_starts() {
    let case = Case::start(&[], &["en"]).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        case.sign_in().await;
        case.choose_model().await;
        case.world.lock().unwrap().refusal = Some(StatusCode::NOT_FOUND);
        case.hold_import().await;
        assert!(case.harness.run_kind("ai_import_review").await);
        let runs = case.harness.runs().await;
        assert_eq!(runs[0]["state"], "failed", "{runs:?}");
        case.world.lock().unwrap().refusal = None;

        let anime = case.download_episode().await;
        assert!(case.harness.run_kind("acquisition_import").await);
        assert_eq!(case.reason(anime).await, "import_quality_check");

        let worker = tokio::spawn(jobs::run(case.harness.state.clone()));
        tokio::time::timeout(Duration::from_secs(60), async {
            while case.imported_episodes(anime).await.is_empty()
                || case
                    .harness
                    .runs()
                    .await
                    .iter()
                    .any(|run| run["state"] == "running")
                || case.world.lock().unwrap().questions.len() < 2
            {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
        })
        .await
        .expect("both downloads are decided without the owner");
        worker.abort();
        assert_eq!(case.imported_episodes(anime).await, [1]);
        let runs = case.harness.runs().await;
        let summary = |title: &str| {
            runs.iter()
                .find(|run| run["title"] == title && run["state"] == "answered")
                .map(|run| run["summary"].clone())
        };
        assert_eq!(
            summary("Lantern Parade"),
            Some(json!("It is the first episode."))
        );
        assert_eq!(
            summary("Lantern Dancer"),
            Some(json!("It is another film."))
        );
    })
    .catch_unwind()
    .await;
    case.finish(outcome).await;
}
