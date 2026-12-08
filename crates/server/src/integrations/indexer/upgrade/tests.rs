use super::*;
use crate::billing::test_licence as licence;
use crate::{
    auth,
    config::Config,
    jobs,
    requests::scope::{ExpectedEpisode, RequestScope},
};
use futures_util::FutureExt;
use serde_json::json;
use std::path::Path;

fn uniform(wanted: i16) -> Thresholds {
    Thresholds {
        movies: wanted,
        series: wanted,
        anime: wanted,
        adult: wanted,
        hentai: wanted,
    }
}

async fn video(state: &AppState, path: &Path, size: &str) {
    let status = tokio::process::Command::new(&state.config.ffmpeg)
        .args([
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-f",
            "lavfi",
            "-i",
            &format!("testsrc2=size={size}:rate=10:duration=0.2"),
            "-c:v",
            "libx264",
            "-threads",
            "1",
            "-pix_fmt",
            "yuv420p",
        ])
        .arg(path)
        .status()
        .await
        .unwrap();
    assert!(status.success());
}

async fn movie_files(state: &AppState, movie: Uuid) -> Vec<(Uuid, Uuid, String)> {
    sqlx::query_as("SELECT f.id,f.item_id,f.path FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=$1 ORDER BY f.path")
        .bind(movie)
        .fetch_all(&state.db)
        .await
        .unwrap()
}

async fn movie_due(state: &AppState, item: Uuid, wanted: i16) -> Option<(Uuid, Option<u16>)> {
    movies::candidates(state, &uniform(wanted), 20)
        .await
        .unwrap()
        .0
        .into_iter()
        .find(|candidate| candidate.item == item)
        .map(|candidate| (candidate.file, candidate.resolution))
}

async fn movie_check(state: &AppState, item: Uuid) -> (i32, i32) {
    sqlx::query_as("SELECT misses,round(extract(epoch FROM next_check_at-now())/86400)::integer FROM movie_upgrade_checks WHERE item_id=$1")
        .bind(item)
        .fetch_one(&state.db)
        .await
        .unwrap()
}

async fn verify_movies(state: &AppState, identity: &auth::Identity, root: &Path) {
    let folder = root.join("Upgrade Movie (2020)");
    tokio::fs::create_dir_all(&folder).await.unwrap();
    let old_path = folder.join("Upgrade Movie (2020) WEBDL-480p.mp4");
    video(state, &old_path, "160x90").await;
    tokio::fs::write(
        folder.join("movie.nfo"),
        "<movie><title>Upgrade Movie</title><year>2020</year><uniqueid type='tmdb'>77</uniqueid></movie>",
    )
    .await
    .unwrap();
    let library = Uuid::new_v4();
    sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Movies') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library")
        .bind(library)
        .bind(tokio::fs::canonicalize(root).await.unwrap().to_str().unwrap())
        .execute(&state.db)
        .await
        .unwrap();
    jobs::scan_library(state, library).await.unwrap();
    let movie: Uuid = sqlx::query_scalar("SELECT id FROM movie_works WHERE library_id=$1")
        .bind(library)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let files = movie_files(state, movie).await;
    assert_eq!(files.len(), 1);
    let (old_file, old_item, _) = files[0].clone();

    eprintln!("Upgrades: a movie below the wanted quality is checked towards it");
    assert_eq!(
        movie_due(state, old_item, 1080).await,
        Some((old_file, None))
    );
    assert_eq!(
        movie_due(state, old_item, 480).await,
        Some((old_file, Some(480)))
    );

    eprintln!("Upgrades: an upgrade request stays open while the file is owned");
    let request = creation::ResolvedRequest {
        title: "Upgrade Movie".into(),
        kind: "movie".into(),
        protected: false,
        scope: RequestScope::Title,
        source: Some(Patch {
            provider: "tmdb".into(),
            reference: Reference {
                entity: "movie".into(),
                id: "77".into(),
                locale: "en-US".into(),
            },
            fields: json!({"title":"Upgrade Movie","year":2020,"runtime":100,"original_language":"en"}),
            external_ids: json!({"tmdb:movie":{"entity":"movie","id":"77"}}),
            aliases: Vec::new(),
            fetched_at: Utc::now(),
            attribution: "Upgrade test".into(),
        }),
        episodes: Vec::new(),
        languages: Vec::new(),
        resolution: None,
        upgrade_files: vec![old_file],
    };
    let created = creation::create(state, identity, &request).await.unwrap();
    assert_eq!(created.status, "monitoring");
    let policy =
        crate::wanted::policy_for_request(&mut state.db.acquire().await.unwrap(), created.id, None)
            .await
            .unwrap();
    assert_eq!(
        policy.upgrade.map(|baseline| baseline.resolution),
        Some(480)
    );
    assert_eq!(movie_due(state, old_item, 1080).await, None);

    eprintln!("Upgrades: a finished upgrade replaces the old file and keeps the item");
    let new_path = folder.join("Upgrade Movie (2020) Bluray-720p.mp4");
    video(state, &new_path, "1280x720").await;
    jobs::scan_library(state, library).await.unwrap();
    let files = movie_files(state, movie).await;
    assert_eq!(files.len(), 2);
    let (new_file, new_item, _) = files
        .iter()
        .find(|(file, ..)| *file != old_file)
        .cloned()
        .unwrap();
    assert_ne!(new_item, old_item);
    sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration,watched,updated_at) VALUES($1,$2,10,100,false,now())")
        .bind(identity.profile_id)
        .bind(old_item)
        .execute(&state.db)
        .await
        .unwrap();
    let mut tx = state.db.begin().await.unwrap();
    sqlx::query("INSERT INTO request_items(request_id,item_id) VALUES($1,$2)")
        .bind(created.id)
        .bind(new_item)
        .execute(&mut *tx)
        .await
        .unwrap();
    requests::record_change(&mut tx, created.id, "available", Some("import_completed"))
        .await
        .unwrap();
    tx.commit().await.unwrap();
    assert_eq!(replace(state, created.id).await.unwrap(), None);
    assert!(!tokio::fs::try_exists(&old_path).await.unwrap());
    assert!(tokio::fs::try_exists(&new_path).await.unwrap());
    let files = movie_files(state, movie).await;
    assert_eq!(files.len(), 1);
    assert_eq!((files[0].0, files[0].1), (new_file, old_item));
    let leftover: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM items WHERE id=$1)")
        .bind(new_item)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert!(!leftover);
    let progress: i64 = sqlx::query_scalar("SELECT count(*) FROM progress WHERE item_id=$1")
        .bind(old_item)
        .fetch_one(&state.db)
        .await
        .unwrap();
    assert_eq!(progress, 1);
    assert_eq!(replace(state, created.id).await.unwrap(), None);
    assert!(tokio::fs::try_exists(&new_path).await.unwrap());

    eprintln!("Upgrades: a version above the wanted quality is checked at its own resolution");
    assert_eq!(
        movie_due(state, old_item, 480).await,
        Some((new_file, Some(720)))
    );

    eprintln!("Upgrades: every check without an upgrade doubles the wait, an upgrade resets it");
    let candidate = movies::candidates(state, &uniform(480), 20)
        .await
        .unwrap()
        .0
        .into_iter()
        .find(|candidate| candidate.item == old_item)
        .unwrap();
    let mut connection = state.db.acquire().await.unwrap();
    movies::remember(&mut connection, &candidate, Some((created.id, 3)))
        .await
        .unwrap();
    assert_eq!(movie_check(state, old_item).await, (1, 3));
    movies::remember(&mut connection, &candidate, Some((created.id, 3)))
        .await
        .unwrap();
    assert_eq!(movie_check(state, old_item).await, (2, 6));
    pace::upgraded(&mut connection, created.id).await.unwrap();
    assert_eq!(movie_check(state, old_item).await, (0, 3));
    drop(connection);
    assert_eq!(movie_due(state, old_item, 480).await, None);

    eprintln!("Upgrades: a search without a better release closes quietly");
    let request = creation::ResolvedRequest {
        upgrade_files: vec![new_file],
        ..request
    };
    let unmatched = creation::create(state, identity, &request).await.unwrap();
    assert_eq!(unmatched.status, "monitoring");
    assert!(close_unmatched(state, unmatched.id).await.unwrap());
    let (status, reason): (String, Option<String>) =
        sqlx::query_as("SELECT status,reason FROM requests WHERE id=$1")
            .bind(unmatched.id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(
        (status.as_str(), reason.as_deref()),
        ("cancelled", Some("no_upgrade_found"))
    );
    assert!(!close_unmatched(state, unmatched.id).await.unwrap());
}

async fn episode(state: &AppState, folder: &Path, name: &str, number: u32, size: &str) {
    video(state, &folder.join(format!("{name}.mp4")), size).await;
    tokio::fs::write(
        folder.join(format!("{name}.nfo")),
        format!("<episodedetails><title>Episode {number}</title><season>1</season><episode>{number}</episode></episodedetails>"),
    )
    .await
    .unwrap();
}

async fn episode_files(state: &AppState, series: Uuid, number: i32) -> Vec<(Uuid, Uuid)> {
    sqlx::query_as("SELECT f.id,f.item_id FROM tv_episodes e JOIN tv_seasons n ON n.id=e.season_id JOIN tv_episode_items m ON m.episode_id=e.id JOIN media_files f ON f.item_id=m.item_id WHERE e.series_id=$1 AND n.number=1 AND e.number=$2 ORDER BY f.path")
        .bind(series)
        .bind(number)
        .fetch_all(&state.db)
        .await
        .unwrap()
}

async fn verify_seasons(state: &AppState, identity: &auth::Identity, root: &Path) {
    let folder = root.join("Upgrade Show");
    tokio::fs::create_dir_all(&folder).await.unwrap();
    tokio::fs::write(
        folder.join("tvshow.nfo"),
        "<tvshow><title>Upgrade Show</title><uniqueid type='tmdb'>88</uniqueid></tvshow>",
    )
    .await
    .unwrap();
    episode(state, &folder, "S01E01", 1, "160x90").await;
    episode(state, &folder, "S01E02", 2, "160x90").await;
    episode(state, &folder, "S01E03", 3, "1280x720").await;
    let library = Uuid::new_v4();
    sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Series') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'series',$2,'series/tv',$2 FROM library")
        .bind(library)
        .bind(tokio::fs::canonicalize(&folder).await.unwrap().to_str().unwrap())
        .execute(&state.db)
        .await
        .unwrap();
    jobs::scan_library(state, library).await.unwrap();
    let series: Uuid = sqlx::query_scalar("SELECT id FROM tv_series WHERE library_id=$1")
        .bind(library)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let first = episode_files(state, series, 1).await;
    let second = episode_files(state, series, 2).await;
    assert_eq!((first.len(), second.len()), (1, 1));

    eprintln!("Upgrades: a season is due with the episodes at its lowest quality");
    let (due, _) = seasons::candidates(state, &uniform(720), 20).await.unwrap();
    let season = due
        .iter()
        .find(|candidate| candidate.series == series)
        .unwrap();
    assert_eq!(
        (season.season, season.class, season.strict),
        (1, 480, false)
    );
    assert_eq!(season.episodes, vec![(1, first[0].0), (2, second[0].0)]);
    assert!(
        seasons::candidates(state, &uniform(480), 20)
            .await
            .unwrap()
            .0
            .iter()
            .any(|candidate| candidate.series == series
                && candidate.strict
                && candidate.episodes.len() == 2)
    );

    eprintln!("Upgrades: a season upgrade measures against its best owned episode");
    let request = creation::ResolvedRequest {
        title: "Upgrade Show".into(),
        kind: "series".into(),
        protected: false,
        scope: RequestScope::Season { season: 1 },
        source: Some(Patch {
            provider: "tmdb".into(),
            reference: Reference {
                entity: "tv".into(),
                id: "88".into(),
                locale: "en-US".into(),
            },
            fields: json!({"title":"Upgrade Show","year":2020,"runtime":30,"original_language":"en"}),
            external_ids: json!({"tmdb:tv":{"entity":"tv","id":"88"}}),
            aliases: Vec::new(),
            fetched_at: Utc::now(),
            attribution: "Upgrade test".into(),
        }),
        episodes: (1..=2)
            .map(|number| ExpectedEpisode {
                season: 1,
                episode: number,
                provider_id: None,
                title: None,
                air_date: None,
            })
            .collect(),
        languages: Vec::new(),
        resolution: None,
        upgrade_files: vec![first[0].0, second[0].0],
    };
    let created = creation::create(state, identity, &request).await.unwrap();
    assert_eq!(created.status, "monitoring");
    let policy =
        crate::wanted::policy_for_request(&mut state.db.acquire().await.unwrap(), created.id, None)
            .await
            .unwrap();
    assert_eq!(
        policy.upgrade.map(|baseline| baseline.resolution),
        Some(480)
    );
    assert!(
        !seasons::candidates(state, &uniform(720), 20)
            .await
            .unwrap()
            .0
            .iter()
            .any(|candidate| candidate.series == series)
    );

    eprintln!("Upgrades: each upgraded episode replaces its own file");
    episode(state, &folder, "S01E01 720p", 1, "1280x720").await;
    jobs::scan_library(state, library).await.unwrap();
    let upgraded = episode_files(state, series, 1).await;
    assert_eq!(upgraded.len(), 2);
    let (new_file, new_item) = *upgraded
        .iter()
        .find(|(file, _)| *file != first[0].0)
        .unwrap();
    sqlx::query("INSERT INTO request_items(request_id,item_id) VALUES($1,$2)")
        .bind(created.id)
        .bind(new_item)
        .execute(&state.db)
        .await
        .unwrap();
    assert_eq!(replace(state, created.id).await.unwrap(), None);
    assert!(
        !tokio::fs::try_exists(folder.join("S01E01.mp4"))
            .await
            .unwrap()
    );
    assert!(
        tokio::fs::try_exists(folder.join("S01E02.mp4"))
            .await
            .unwrap()
    );
    assert_eq!(
        episode_files(state, series, 1).await,
        vec![(new_file, first[0].1)]
    );
    assert_eq!(episode_files(state, series, 2).await, second);
    let remaining: Vec<Uuid> =
        sqlx::query_scalar("SELECT file_id FROM request_upgrade_files WHERE request_id=$1")
            .bind(created.id)
            .fetch_all(&state.db)
            .await
            .unwrap();
    assert_eq!(remaining, vec![second[0].0]);
    assert_eq!(replace(state, created.id).await.unwrap(), None);
    assert!(
        tokio::fs::try_exists(folder.join("S01E02.mp4"))
            .await
            .unwrap()
    );
}

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and FFmpeg-generated media"]
async fn upgrades_replace_owned_movies_and_episodes_and_close_quietly_without_a_better_release() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("quality_upgrades_{}", Uuid::new_v4().simple());
    config.data_root = root.path().join("data");
    let schema = config.schema.clone();
    let mut state = crate::connect(config, true).await.unwrap();
    state.licence = std::sync::Arc::new(licence::plus(&state.config.licence_directory()));
    let account = auth::insert_account(
        &state,
        auth::AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "upgrades".into(),
            password: "Quality upgrade password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (_, identity) = auth::new_session(&state, account, profile, "Upgrade test", false)
        .await
        .unwrap();
    let media = root.path().join("media");
    tokio::fs::create_dir_all(&media).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        verify_movies(&state, &identity, &media.join("movies")).await;
        verify_seasons(&state, &identity, &media.join("series")).await;
    })
    .catch_unwind()
    .await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
