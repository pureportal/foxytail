#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/jobs.rs"]
mod queued;

#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    AppState, acquisition_import,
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
        assert_eq!(response.status(), 200, "{path}");
        response.json().await.unwrap()
    }
}

async fn library(state: &AppState, path: &Path) -> Uuid {
    tokio::fs::create_dir_all(path).await.unwrap();
    let path = tokio::fs::canonicalize(path).await.unwrap();
    let id = Uuid::new_v4();
    sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Episode NFO') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'series',$2,'series/tv',$2 FROM library").bind(id).bind(path.to_str().unwrap()).execute(&state.db).await.unwrap();
    id
}

async fn sidecars(root: &Path, stem: &str, show_id: Option<&str>) {
    tokio::fs::write(
        root.join("tvshow.nfo"),
        format!(
            "<tvshow><title>NFO series</title>{}</tvshow>",
            show_id
                .map(|id| format!("<uniqueid type='tmdb'>{id}</uniqueid>"))
                .unwrap_or_default()
        ),
    )
    .await
    .unwrap();
    for (season, number, absolute, title, episode_id) in [
        (1, 12, 12, "Last orbit", "101"),
        (2, 1, 13, "First sunrise", "102"),
    ] {
        tokio::fs::write(root.join(format!("{stem}-S{season:02}E{number:02}.nfo")),format!("<episodedetails><title>{title}</title><plot>Individual plot {absolute}</plot><aired>2026-10-01</aired><absolute_episode>{absolute}</absolute_episode><originaltitle>Alias orbit {absolute}</originaltitle><uniqueid type='tmdb'>{episode_id}</uniqueid></episodedetails>")).await.unwrap();
    }
}

async fn catalog(state: &AppState, api: &Api, original: &Path, root: &Path) {
    let library = library(state, root).await;
    tokio::fs::copy(original, root.join("Combined.mp4"))
        .await
        .unwrap();
    sidecars(root, "Combined", Some("7001")).await;
    jobs::scan_library(state, library).await.unwrap();
    let series = api
        .get(&format!("/api/v1/television/series?library_id={library}"))
        .await;
    assert_eq!(series["items"].as_array().unwrap().len(), 1);
    let series = series["items"][0]["id"].as_str().unwrap();
    let route = format!("/api/v1/television/series/{series}/episodes");
    let episodes = api.get(&route).await;
    let rows = episodes["items"].as_array().unwrap();
    assert_eq!(rows.len(), 2, "{episodes}");
    assert_eq!(rows[0]["title"], "Last orbit");
    assert_eq!(rows[1]["title"], "First sunrise");
    assert_eq!(rows[0]["air_date"], "2026-10-01");
    assert_eq!(rows[0]["metadata_provenance"]["title"]["source"], "nfo");
    assert_eq!(rows[0]["versions"][0]["id"], rows[1]["versions"][0]["id"]);
    assert!(
        rows[0]["versions"][0]["metadata"]
            .get("episode_details")
            .is_none()
    );
    let item: Uuid = sqlx::query_scalar("SELECT id FROM items WHERE library_id=$1")
        .bind(library)
        .fetch_one(&state.db)
        .await
        .unwrap();
    for query in ["First sunrise", "Alias orbit 13"] {
        let response = api
            .client
            .get(format!("{}/api/v1/items", api.origin))
            .bearer_auth(&api.token)
            .query(&[("query", query), ("library_id", &library.to_string())])
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 200);
        let result: Value = response.json().await.unwrap();
        assert_eq!(result["items"].as_array().unwrap().len(), 1, "{result}");
    }
    let revision: i64 =
        sqlx::query_scalar("SELECT count(*) FROM metadata_history WHERE item_id=$1")
            .bind(item)
            .fetch_one(&state.db)
            .await
            .unwrap();
    jobs::scan_library(state, library).await.unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM metadata_history WHERE item_id=$1")
            .bind(item)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        revision
    );
    let nfo = root.join("Combined-S02E01.nfo");
    let text = tokio::fs::read_to_string(&nfo)
        .await
        .unwrap()
        .replace("First sunrise", "Updated sunrise");
    tokio::fs::write(&nfo, text).await.unwrap();
    let mut cached = state.clone();
    let mut config = (*cached.config).clone();
    config.ffprobe = "missing-probe-for-sidecar-only-refresh".into();
    cached.config = std::sync::Arc::new(config);
    jobs::scan_library(&cached, library).await.unwrap();
    assert_eq!(
        api.get(&route).await["items"][1]["title"],
        "Updated sunrise"
    );
    let mut tx = state.db.begin().await.unwrap();
    media_server::television::expected::apply(
        &mut tx,
        Uuid::parse_str(series).unwrap(),
        library,
        "tmdb:7001",
        &[media_server::television::expected::ExpectedEpisode {
            season: Some(2),
            number: Some(1),
            absolute_number: Some(13),
            title: Some("Provider sunrise".into()),
            air_date: None,
        }],
    )
    .await
    .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(
        api.get(&route).await["items"][1]["title"],
        "Updated sunrise"
    );
    sqlx::query("UPDATE libraries SET metadata_policy=jsonb_set(metadata_policy,'{fields}', $2) WHERE id=$1").bind(library).bind(json!({"title":["file","tags","nfo","provider","user"]})).execute(&state.db).await.unwrap();
    let preferred = api.get(&route).await;
    assert_eq!(preferred["items"][1]["title"], "Provider sunrise");
    assert_eq!(
        preferred["items"][1]["metadata_provenance"]["title"]["source"],
        "provider"
    );
    let expected = format!("/api/v1/television/series/{series}/expected");
    let result = api
        .call(
            Method::PUT,
            &expected,
            json!({"revision":0,"episodes":[{"season":2,"number":1,"title":null,"air_date":null}]}),
        )
        .await;
    assert_eq!(result.status(), 204);
    let cleared = api.get(&route).await;
    assert!(cleared["items"][1]["title"].is_null(), "{cleared}");
    assert_eq!(
        cleared["items"][1]["metadata_provenance"]["title"]["source"],
        "user"
    );
    tokio::fs::copy(original, root.join("Conflicting.mp4"))
        .await
        .unwrap();
    sidecars(root, "Conflicting", Some("7001")).await;
    let conflict = root.join("Conflicting-S02E01.nfo");
    tokio::fs::write(
        &conflict,
        tokio::fs::read_to_string(&conflict)
            .await
            .unwrap()
            .replace(">102<", ">999<"),
    )
    .await
    .unwrap();
    jobs::scan_library(state, library).await.unwrap();
    let reviews = api.get("/api/v1/television/reviews").await;
    assert!(
        reviews["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["item"]["library_id"] == library.to_string()
                && entry["reason"] == "conflicting_identity"),
        "{reviews}"
    );
    sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
        .bind(library)
        .execute(&state.db)
        .await
        .unwrap();
    assert_eq!(
        api.call(Method::GET, &route, Value::Null).await.status(),
        404
    );
}

async fn imports(
    state: &AppState,
    api: &Api,
    profile: Uuid,
    original: &Path,
    incoming: &Path,
    root: &Path,
) {
    let library = library(state, root).await;
    let integration = Uuid::new_v4();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'sabnzbd','NFO imports','http://127.0.0.1:9',$2,$3)")
        .bind(integration).bind(security::encrypt("fixture",&state.config.master_key).unwrap()).bind(json!({"download_path":{"remote_root":"/downloads","local_root":incoming}})).execute(&state.db).await.unwrap();
    for reviewed in [false, true] {
        let acquisition = Uuid::new_v4();
        let request = Uuid::new_v4();
        let folder = format!("foxytail-{acquisition}");
        let source = incoming.join(&folder);
        tokio::fs::create_dir_all(&source).await.unwrap();
        tokio::fs::copy(original, source.join("Combined.mp4"))
            .await
            .unwrap();
        sidecars(&source, "Combined", (!reviewed).then_some("7002")).await;
        let identity = if reviewed { "7003" } else { "7002" };
        let snapshot = json!({"provider":"tmdb","reference":{"entity":"tv","id":identity,"locale":"en-US"},"fields":{"title":"Imported NFO series"},"external_ids":{"tmdb:tv":{"entity":"tv","id":identity}},"fetched_at":chrono::Utc::now(),"attribution":"Fixture provider"});
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,'series','Imported NFO series','validating','{\"type\":\"title\"}',$3)").bind(request).bind(profile).bind(snapshot).execute(&state.db).await.unwrap();
        for (season, episode, provider) in [(1, 12, "101"), (2, 1, "102")] {
            sqlx::query("INSERT INTO request_episodes(request_id,season,episode,provider_id,title) VALUES($1,$2,$3,$4,'Provider title')").bind(request).bind(season).bind(episode).bind((!reviewed).then_some(provider)).execute(&state.db).await.unwrap();
        }
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,library_id,fingerprint,download_id,status,source_directory) VALUES($1,$2,$3,$4,$5,$5,'validating',$6)").bind(acquisition).bind(request).bind(integration).bind(library).bind(acquisition.to_string()).bind(format!("/downloads/{folder}")).execute(&state.db).await.unwrap();
        let action = format!("/api/v1/integrations/{integration}/action");
        if reviewed {
            assert!(acquisition_import::run(state, acquisition).await.is_err());
            let review_route =
                format!("/api/v1/integrations/{integration}/downloads/{acquisition}/import-review");
            let review = api.get(&review_route).await;
            assert_eq!(
                review["files"][0]["metadata_files"]
                    .as_array()
                    .unwrap()
                    .len(),
                3
            );
            assert_eq!(
                review["files"][0]["episode_members"]
                    .as_array()
                    .unwrap()
                    .len(),
                2
            );
            assert_eq!(review["can_reinspect"], true);
            let confirmation = json!({"manifest_hash":review["manifest_hash"],"identity_confirmed":true,"files":[{"file_index":0,"season":null,"episodes":[],"members":review["files"][0]["episode_members"]}]});
            let changed = source.join("Combined-S02E01.nfo");
            tokio::fs::write(
                &changed,
                tokio::fs::read_to_string(&changed)
                    .await
                    .unwrap()
                    .replace("First sunrise", "Reviewed sunrise"),
            )
            .await
            .unwrap();
            assert_eq!(
                api.call(
                    Method::POST,
                    &action,
                    json!({"action":"import","download_id":acquisition,"confirmation":confirmation})
                )
                .await
                .status(),
                200
            );
            queued::run(state, &format!("acquisition_import:{acquisition}")).await;
            assert_eq!(
                sqlx::query_scalar::<_, i64>(
                    "SELECT count(*) FROM import_journal WHERE acquisition_id=$1"
                )
                .bind(acquisition)
                .fetch_one(&state.db)
                .await
                .unwrap(),
                0
            );
            assert_eq!(
                api.call(
                    Method::POST,
                    &action,
                    json!({"action":"reinspect","download_id":acquisition})
                )
                .await
                .status(),
                200
            );
            queued::run(state, &format!("acquisition_inspect:{acquisition}")).await;
            let mut fresh = api.get(&review_route).await;
            assert_ne!(fresh["manifest_hash"], review["manifest_hash"]);
            let first_hash = fresh["manifest_hash"].clone();
            assert_eq!(
                api.call(
                    Method::POST,
                    &action,
                    json!({"action":"reinspect","download_id":acquisition})
                )
                .await
                .status(),
                200
            );
            queued::run(state, &format!("acquisition_inspect:{acquisition}")).await;
            fresh = api.get(&review_route).await;
            assert_ne!(fresh["manifest_hash"], first_hash);
            assert_eq!(
                api.call(
                    Method::POST,
                    &action,
                    json!({"action":"import","download_id":acquisition,"confirmation":confirmation})
                )
                .await
                .status(),
                409
            );
            let mut confirmation = confirmation;
            confirmation["manifest_hash"] = fresh["manifest_hash"].clone();
            sqlx::query("UPDATE request_episodes SET provider_id='999' WHERE request_id=$1 AND season=1 AND episode=12").bind(request).execute(&state.db).await.unwrap();
            assert_eq!(
                api.call(
                    Method::POST,
                    &action,
                    json!({"action":"import","download_id":acquisition,"confirmation":confirmation})
                )
                .await
                .status(),
                200
            );
            queued::run(state, &format!("acquisition_import:{acquisition}")).await;
            assert_eq!(
                sqlx::query_scalar::<_, String>("SELECT reason FROM requests WHERE id=$1")
                    .bind(request)
                    .fetch_one(&state.db)
                    .await
                    .unwrap(),
                "import_identity_mismatch"
            );
            assert_eq!(
                sqlx::query_scalar::<_, i64>(
                    "SELECT count(*) FROM import_journal WHERE acquisition_id=$1"
                )
                .bind(acquisition)
                .fetch_one(&state.db)
                .await
                .unwrap(),
                0
            );
            sqlx::query("UPDATE request_episodes SET provider_id='101' WHERE request_id=$1 AND season=1 AND episode=12").bind(request).execute(&state.db).await.unwrap();
            assert_eq!(
                api.call(
                    Method::POST,
                    &action,
                    json!({"action":"import","download_id":acquisition,"confirmation":confirmation})
                )
                .await
                .status(),
                200
            );
            queued::run(state, &format!("acquisition_import:{acquisition}")).await;
        } else {
            acquisition_import::run(state, acquisition).await.unwrap();
        }
        let status: String = sqlx::query_scalar("SELECT status FROM requests WHERE id=$1")
            .bind(request)
            .fetch_one(&state.db)
            .await
            .unwrap();
        let reason: Option<String> = sqlx::query_scalar("SELECT reason FROM requests WHERE id=$1")
            .bind(request)
            .fetch_one(&state.db)
            .await
            .unwrap();
        let reviews:Vec<Value>=sqlx::query_scalar("SELECT jsonb_build_object('reason',v.reason,'metadata',i.metadata,'identifiers',i.external_ids) FROM tv_match_reviews v JOIN items i ON i.id=v.item_id WHERE i.library_id=$1").bind(library).fetch_all(&state.db).await.unwrap();
        assert_eq!(
            status, "available",
            "reviewed={reviewed},reason={reason:?},reviews={reviews:?}"
        );
        let journals:Vec<(String,String,String,String)>=sqlx::query_as("SELECT source,destination,asset_kind,state FROM import_journal WHERE acquisition_id=$1").bind(acquisition).fetch_all(&state.db).await.unwrap();
        assert_eq!(journals.len(), 4);
        assert_eq!(
            journals
                .iter()
                .filter(|(_, _, kind, _)| kind == "metadata")
                .count(),
            3
        );
        for (source, destination, _, status) in journals {
            assert_eq!(status, "published");
            assert_eq!(
                tokio::fs::read(&source).await.unwrap(),
                tokio::fs::read(&destination).await.unwrap()
            );
        }
        assert_eq!(
            sqlx::query_scalar::<_, i64>(
                "SELECT count(DISTINCT item_id) FROM request_episode_items WHERE request_id=$1"
            )
            .bind(request)
            .fetch_one(&state.db)
            .await
            .unwrap(),
            1
        );
        assert_eq!(
            api.call(
                Method::POST,
                &action,
                json!({"action":"reinspect","download_id":acquisition})
            )
            .await
            .status(),
            409
        );
        acquisition_import::run(state, acquisition).await.unwrap();
        sqlx::query("UPDATE acquisitions SET status='needs_attention' WHERE id=$1")
            .bind(acquisition)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("UPDATE requests SET status='needs_attention' WHERE id=$1")
            .bind(request)
            .execute(&state.db)
            .await
            .unwrap();
        let locked = api
            .call(
                Method::POST,
                &action,
                json!({"action":"reinspect","download_id":acquisition}),
            )
            .await;
        assert_eq!(locked.status(), 409);
        assert_eq!(
            locked.json::<Value>().await.unwrap()["error"],
            "import_reinspection_locked"
        );
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and FFmpeg in an isolated schema"]
async fn separate_episode_nfos_preserve_catalog_identity_and_verified_imports() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: "episode-nfo-admin".into(),
                password: security::token(),
                adult: true,
                admin: true,
            },
        )
        .await
        .unwrap();
        let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&state.db)
            .await
            .unwrap();
        let (token, _) = auth::new_session(&state, account, profile, "NFO checks", false)
            .await
            .unwrap();
        let api = Api {
            client: Client::new(),
            origin,
            token,
        };
        let original = directory.path().join("original.mp4");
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
                    "testsrc2=size=128x72:rate=10:duration=1",
                    "-c:v",
                    "libx264",
                    "-pix_fmt",
                    "yuv420p",
                    "-movflags",
                    "+faststart"
                ])
                .arg(&original)
                .status()
                .await
                .unwrap()
                .success()
        );
        catalog(&state, &api, &original, &directory.path().join("catalog")).await;
        let incoming = directory.path().join("incoming");
        tokio::fs::create_dir(&incoming).await.unwrap();
        imports(
            &state,
            &api,
            profile,
            &original,
            &incoming,
            &directory.path().join("imports"),
        )
        .await;
    })
    .catch_unwind()
    .await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
