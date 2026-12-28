#[path = "support/member.rs"]
mod member;
#[path = "support/server.rs"]
mod server;

use chrono::{Days, NaiveDate, Utc};
use futures_util::FutureExt;
use media_server::{
    AppState,
    config::Config,
    integrations::Integration,
    jobs::{self, Workload},
    metadata::providers::{ContentScope, Reference, decode},
    security,
};
use member::Member;
use reqwest::Method;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use uuid::Uuid;

async fn video(state: &AppState, path: &Path) {
    tokio::fs::create_dir_all(path.parent().unwrap())
        .await
        .unwrap();
    let status = tokio::process::Command::new(&state.config.ffmpeg)
        .args(["-hide_banner", "-loglevel", "error", "-y"])
        .args(["-f", "lavfi", "-i", "testsrc2=size=64x64:rate=2:duration=2"])
        .args(["-c:v", "libx264"])
        .arg(path)
        .status()
        .await
        .unwrap();
    assert!(status.success());
}

async fn known_series(state: &AppState, episodes: [(u32, u32, &str, NaiveDate); 4]) {
    sqlx::query("DELETE FROM integrations")
        .execute(&state.db)
        .await
        .unwrap();
    let integration = Uuid::new_v4();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'tmdb','Titles','https://controlled-provider.test',$2,$3)")
        .bind(integration)
        .bind(security::encrypt("fixture-provider-key", &state.config.master_key).unwrap())
        .bind(json!({"cache_ttl_seconds":3600}))
        .execute(&state.db)
        .await
        .unwrap();
    let configuration: Integration = sqlx::query_as(
        "SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1",
    )
    .bind(integration)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let signature = configuration.configuration_signature();
    let reference = Reference {
        entity: "tv".into(),
        id: "42".into(),
        locale: "en-US".into(),
    };
    let series = json!({"id":42,"adult":false,"name":"Night Shift","poster_path":"/poster.jpg","seasons":[{"season_number":1},{"season_number":2}]});
    let patch = decode("tmdb", &reference, series, ContentScope::General).unwrap();
    sqlx::query("INSERT INTO provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'tv','42','en-US',$2,now()+interval '1 hour',$3)")
        .bind(integration)
        .bind(json!(patch))
        .bind(&signature)
        .execute(&state.db)
        .await
        .unwrap();
    for season in [1, 2] {
        let listed: Vec<Value> = episodes
            .iter()
            .filter(|(number, ..)| *number == season)
            .map(|(season, episode, title, date)| json!({"season":season,"episode":episode,"provider_id":format!("{season}{episode}"),"title":title,"air_date":date}))
            .collect();
        sqlx::query("INSERT INTO provider_scope_cache(integration_id,entity,external_id,locale,scope,expires_at,configuration_signature) VALUES($1,'tv/42/season',$2,'en-US',$3,now()+interval '1 hour',$4)")
            .bind(integration)
            .bind(season.to_string())
            .bind(json!(listed))
            .bind(&signature)
            .execute(&state.db)
            .await
            .unwrap();
    }
}

async fn run_job(state: &AppState, kind: &str) {
    sqlx::query("DELETE FROM jobs WHERE kind<>$1")
        .bind(kind)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE jobs SET state='queued',available_at=now()")
        .execute(&state.db)
        .await
        .unwrap();
    for workload in Workload::ALL {
        if !matches!(workload, Workload::Playback) && jobs::run_one(state, workload).await.unwrap()
        {
            return;
        }
    }
    panic!("No {kind} job was waiting");
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn followed_series_are_requested_announced_and_reported() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.library_roots = Vec::new();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = Member::join(&state, &origin, "owner", true).await;
        let mia = Member::join(&state, &origin, "mia", false).await;
        let today = Utc::now().date_naive();
        let (soon, later) = (today + Days::new(1), today + Days::new(8));
        let past = NaiveDate::from_ymd_opt(2020, 1, 1).unwrap();
        known_series(&state, [(1, 1, "Dusk", past), (1, 2, "Midnight", past), (2, 1, "Dawn", soon), (2, 2, "Noon", later)]).await;

        let media = directory.path().join("media");
        let show = media.join("Series").join("TV").join("Night Shift");
        let episode = |season: u32, number: u32| -> PathBuf {
            show.join(format!("Season {season:02}")).join(format!("Night Shift - S{season:02}E{number:02}.mkv"))
        };
        video(&state, &episode(1, 1)).await;
        tokio::fs::write(show.join("tvshow.nfo"), "<tvshow><title>Night Shift</title><uniqueid type=\"tmdb\" default=\"true\">42</uniqueid></tvshow>").await.unwrap();
        let library = owner.expect(Method::POST, "/libraries", json!({"name":"TV","roots":[{"folder":media}]}), 201).await;
        let library: Uuid = library["id"].as_str().unwrap().parse().unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        let series = mia.get("/series").await["items"][0].clone();
        assert_eq!(series["externalIds"]["tmdb:tv"]["id"], "42");
        assert_eq!(series["followed"], false);

        let followed = mia.expect(Method::POST, "/followed-series", json!({"tmdbId":"42"}), 200).await;
        assert_eq!(mia.get("/series").await["items"][0]["followed"], true);
        assert_eq!(mia.get("/followed-series").await["items"], json!([followed]));
        assert_eq!((&followed["title"], &followed["poster"]), (&json!("Night Shift"), &json!("poster.jpg")));
        assert_eq!(followed["seriesId"], series["id"]);
        assert!(owner.listed("/followed-series", "title").await.is_empty());

        run_job(&state, "followed_series").await;
        assert_eq!(mia.get("/followed-series").await["items"][0]["error"], Value::Null);
        let requests: Vec<(Uuid, String, Value)> = sqlx::query_as("SELECT id,status,scope FROM requests").fetch_all(&state.db).await.unwrap();
        let [(request, status, scope)] = &requests[..] else { panic!("{requests:?}") };
        assert_eq!((status.as_str(), &scope["season"]), ("awaiting_approval", &json!(2)));
        let upcoming = mia.get("/upcoming-episodes").await["items"].clone();
        assert_eq!(upcoming.as_array().unwrap().len(), 2);
        assert_eq!((&upcoming[0]["episodeTitle"], &upcoming[0]["airDate"]), (&json!("Dawn"), &json!(soon)));
        assert_eq!(upcoming[0]["seriesId"], series["id"]);
        assert!(owner.listed("/upcoming-episodes", "title").await.is_empty());

        let waiting = owner.get("/notifications").await["items"].clone();
        assert_eq!(waiting.as_array().unwrap().len(), 1);
        assert_eq!((&waiting[0]["kind"], &waiting[0]["title"]), (&json!("approval"), &json!("Night Shift")));
        assert_eq!(waiting[0]["text"], "Season 2 · Requested by mia");
        assert!(mia.listed("/notifications", "title").await.is_empty());
        owner.expect(Method::POST, &format!("/requests/{request}/approve"), Value::Null, 200).await;
        assert!(owner.listed("/notifications", "title").await.is_empty());

        sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)").bind(request).bind(owner.profile).execute(&state.db).await.unwrap();
        video(&state, &episode(2, 1)).await;
        video(&state, &episode(2, 2)).await;
        jobs::scan_library(&state, library).await.unwrap();
        let news = mia.get("/notifications").await["items"].clone();
        assert_eq!(news.as_array().unwrap().len(), 1);
        assert_eq!((&news[0]["kind"], &news[0]["text"]), (&json!("new_episode"), &json!("2 new episodes")));
        assert_eq!((&news[0]["seriesId"], &news[0]["read"]), (&series["id"], &json!(false)));
        let fresh = mia.get("/new-episode-items").await["items"].clone();
        assert_eq!(fresh.as_array().unwrap().len(), 1, "Only the first unwatched new episode is listed");
        assert!(fresh[0]["title"].as_str().unwrap().contains("Night Shift"));
        assert!(owner.listed("/new-episode-items", "title").await.is_empty());
        run_job(&state, "request_coverage").await;
        let ready = owner.get("/notifications").await["items"].clone();
        assert_eq!((&ready[0]["kind"], &ready[0]["text"]), (&json!("ready"), &json!("Season 2 · Ready to watch")));
        assert_eq!(ready[0]["seriesId"], series["id"]);
        assert_eq!(mia.get("/notifications").await["items"].as_array().unwrap().len(), 1);

        assert_eq!(mia.expect(Method::POST, "/notifications/read", Value::Null, 200).await, json!({"marked":1}));
        assert_eq!(mia.get("/notifications").await["items"][0]["read"], true);
        let muted = json!({"ready":true,"newEpisode":false,"approval":true});
        assert_eq!(mia.expect(Method::PUT, "/settings/notifications", muted.clone(), 200).await, muted);
        video(&state, &episode(1, 2)).await;
        jobs::scan_library(&state, library).await.unwrap();
        assert_eq!(mia.get("/notifications").await["items"].as_array().unwrap().len(), 1);

        let options = mia.get("/push-options").await;
        assert_eq!((options["webKey"].as_str().unwrap().len(), &options["google"]), (87, &Value::Null));
        mia.expect(Method::PUT, "/push-subscriptions/current", json!({"subscription":{"service":"google","installation":"cPhone_1"}}), 200).await;
        let refused = mia.expect(Method::PUT, "/push-subscriptions/current", json!({"subscription":{"service":"web","endpoint":"http://push.example","p256dh":"AA","auth":"AA"}}), 422).await;
        assert_eq!(refused["reason"], "invalid_push_subscription");
        let subscribed: Uuid = sqlx::query_scalar("SELECT session_id FROM push_subscriptions").fetch_one(&state.db).await.unwrap();
        assert_eq!(subscribed, mia.session);
        mia.expect(Method::DELETE, "/push-subscriptions/current", Value::Null, 204).await;

        mia.expect(Method::DELETE, "/followed-series/42", Value::Null, 204).await;
        assert!(mia.listed("/followed-series", "title").await.is_empty());
        assert_eq!(mia.get("/series").await["items"][0]["followed"], false);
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
