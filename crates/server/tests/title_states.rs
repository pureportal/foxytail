#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::{future::IntoFuture, path::Path};
use uuid::Uuid;

struct Library {
    id: Uuid,
    movie: Uuid,
    movie_item: Uuid,
    series: Uuid,
    episode_item: Uuid,
}

async fn library(state: &AppState, folder: &Path) -> Library {
    let id = Uuid::new_v4();
    sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,$1::text) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library")
        .bind(id)
        .bind(folder.to_str().unwrap())
        .execute(&state.db)
        .await
        .unwrap();
    let (movie, edition, movie_item) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
    let (series, season, episode, episode_item) = (
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
        Uuid::new_v4(),
    );
    for (item, kind, name) in [
        (movie_item, "movie", "movie.mkv"),
        (episode_item, "series", "episode.mkv"),
    ] {
        sqlx::query(
            "INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,$3,$3,$3)",
        )
        .bind(item)
        .bind(id)
        .bind(kind)
        .execute(&state.db)
        .await
        .unwrap();
        sqlx::query("INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe) VALUES(gen_random_uuid(),$1,$2,1,repeat('a',64),repeat('a',64),'{}')")
            .bind(item)
            .bind(folder.join(name).to_str().unwrap())
            .execute(&state.db)
            .await
            .unwrap();
    }
    sqlx::query("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title) VALUES($1,$2,'tmdb:movie:1','Movie','movie')")
        .bind(movie).bind(id).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO movie_editions(id,movie_id,library_id,identity_key) VALUES($1,$2,$3,'default')")
        .bind(edition).bind(movie).bind(id).execute(&state.db).await.unwrap();
    sqlx::query(
        "INSERT INTO movie_items(item_id,library_id,movie_id,edition_id) VALUES($1,$2,$3,$4)",
    )
    .bind(movie_item)
    .bind(id)
    .bind(movie)
    .bind(edition)
    .execute(&state.db)
    .await
    .unwrap();
    sqlx::query("INSERT INTO tv_series(id,library_id,identity_key,title,sort_title,kind) VALUES($1,$2,'tmdb:tv:2','Series','series','series')")
        .bind(series).bind(id).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO tv_seasons(id,library_id,series_id,number) VALUES($1,$2,$3,1)")
        .bind(season)
        .bind(id)
        .bind(series)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO tv_episodes(id,library_id,series_id,season_id,number) VALUES($1,$2,$3,$4,1)",
    )
    .bind(episode)
    .bind(id)
    .bind(series)
    .bind(season)
    .execute(&state.db)
    .await
    .unwrap();
    sqlx::query("INSERT INTO tv_episode_items(episode_id,item_id,library_id) VALUES($1,$2,$3)")
        .bind(episode)
        .bind(episode_item)
        .bind(id)
        .execute(&state.db)
        .await
        .unwrap();
    Library {
        id,
        movie,
        movie_item,
        series,
        episode_item,
    }
}

async fn states(state: &AppState, profile: Uuid) -> Vec<(String, bool, bool)> {
    sqlx::query_as("SELECT title_key,watched,favorite FROM title_states WHERE profile_id=$1 ORDER BY title_key")
        .bind(profile)
        .fetch_all(&state.db)
        .await
        .unwrap()
}

async fn remove_titles(state: &AppState) {
    jobs::enqueue(state, "title_removal", json!({}), "title_removal".into())
        .await
        .unwrap();
    sqlx::query("UPDATE jobs SET available_at=now() WHERE idempotency_key='title_removal' AND state='queued'")
        .execute(&state.db)
        .await
        .unwrap();
    assert!(job_dispatch::run_next(state).await.unwrap());
}

async fn removed(origin: &str, token: &str) -> i64 {
    let response = Client::new()
        .get(format!("{origin}/api/v1/removed-titles"))
        .bearer_auth(token)
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), 200);
    response.json::<Value>().await.unwrap()["count"]
        .as_i64()
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis with an isolated schema"]
async fn title_states_survive_library_replacement_and_removal() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().join("data");
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let server =
        tokio::spawn(axum::serve(listener, media_server::router(state.clone())).into_future());
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: "title-states".into(),
                password: Uuid::new_v4().simple().to_string(),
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
        let token = auth::new_session(&state, account, profile, "Title states", false)
            .await
            .unwrap()
            .0;
        sqlx::query("UPDATE sessions SET settings_until=now()+interval '10 minutes'")
            .execute(&state.db)
            .await
            .unwrap();
        let old_folder = root.path().join("old");
        let new_folder = root.path().join("new");
        for folder in [&old_folder, &new_folder] {
            std::fs::create_dir_all(folder).unwrap();
            std::fs::write(folder.join("keep.txt"), "").unwrap();
        }

        let old = library(&state, &old_folder).await;
        for item in [old.movie_item, old.episode_item] {
            sqlx::query("INSERT INTO progress(profile_id,item_id,position,watched) VALUES($1,$2,0,true)")
                .bind(profile).bind(item).execute(&state.db).await.unwrap();
        }
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)")
            .bind(profile).bind(old.movie_item).execute(&state.db).await.unwrap();
        sqlx::query("DELETE FROM favorites WHERE profile_id=$1 AND item_id=$2")
            .bind(profile).bind(old.movie_item).execute(&state.db).await.unwrap();
        assert_eq!(
            states(&state, profile).await,
            vec![("episode:tmdb:tv:2:1x1".into(), true, false), ("movie:tmdb:movie:1".into(), true, false)]
        );
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)")
            .bind(profile).bind(old.movie_item).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO watchlist(id,profile_id,library_id,movie_id) VALUES(gen_random_uuid(),$1,$2,$3)")
            .bind(profile).bind(old.id).bind(old.movie).execute(&state.db).await.unwrap();
        let collection = Uuid::new_v4();
        sqlx::query("INSERT INTO collections(id,profile_id,library_id,name) VALUES($1,$2,$3,'Saved')")
            .bind(collection).bind(profile).bind(old.id).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO collection_entries(id,collection_id,library_id,position,movie_id) VALUES(gen_random_uuid(),$1,$2,1,$3)")
            .bind(collection).bind(old.id).bind(old.movie).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO collection_entries(id,collection_id,library_id,position,series_id) VALUES(gen_random_uuid(),$1,$2,2,$3)")
            .bind(collection).bind(old.id).bind(old.series).execute(&state.db).await.unwrap();

        sqlx::query("DELETE FROM libraries WHERE id=$1")
            .bind(old.id)
            .execute(&state.db)
            .await
            .unwrap();
        assert_eq!(
            states(&state, profile).await,
            vec![("episode:tmdb:tv:2:1x1".into(), true, false), ("movie:tmdb:movie:1".into(), true, true)]
        );
        let detached: (Option<Uuid>, Option<Uuid>, String) = sqlx::query_as("SELECT library_id,movie_id,title_key FROM watchlist WHERE profile_id=$1")
            .bind(profile).fetch_one(&state.db).await.unwrap();
        assert_eq!(detached, (None, None, "movie:tmdb:movie:1".into()));
        let entries: i64 = sqlx::query_scalar("SELECT count(*) FROM collection_entries WHERE collection_id=$1 AND library_id IS NULL AND movie_id IS NULL AND series_id IS NULL")
            .bind(collection).fetch_one(&state.db).await.unwrap();
        assert_eq!(entries, 2);
        assert_eq!(removed(&origin, &token).await, 2);

        let new = library(&state, &new_folder).await;
        let restored: (bool, bool, bool) = sqlx::query_as(
            "SELECT EXISTS(SELECT 1 FROM progress WHERE profile_id=$1 AND item_id=$2 AND watched),
                    EXISTS(SELECT 1 FROM favorites WHERE profile_id=$1 AND item_id=$2),
                    EXISTS(SELECT 1 FROM progress WHERE profile_id=$1 AND item_id=$3 AND watched)",
        )
        .bind(profile).bind(new.movie_item).bind(new.episode_item)
        .fetch_one(&state.db).await.unwrap();
        assert_eq!(restored, (true, true, true));
        let attached: (Option<Uuid>, Option<Uuid>) = sqlx::query_as("SELECT library_id,movie_id FROM watchlist WHERE profile_id=$1")
            .bind(profile).fetch_one(&state.db).await.unwrap();
        assert_eq!(attached, (Some(new.id), Some(new.movie)));
        let adopted: (Option<Uuid>, i64) = sqlx::query_as("SELECT c.library_id,(SELECT count(*) FROM collection_entries e WHERE e.collection_id=c.id AND e.library_id=$2 AND (e.movie_id=$3 OR e.series_id=$4)) FROM collections c WHERE c.id=$1")
            .bind(collection).bind(new.id).bind(new.movie).bind(new.series)
            .fetch_one(&state.db).await.unwrap();
        assert_eq!(adopted, (Some(new.id), 2));
        assert_eq!(removed(&origin, &token).await, 0);
        let collections = Client::new()
            .get(format!("{origin}/api/v1/collections"))
            .bearer_auth(&token)
            .send()
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        assert_eq!(collections["items"][0]["entry_count"], json!(2), "{collections}");

        sqlx::query("UPDATE media_files SET available=false WHERE item_id=$1")
            .bind(new.movie_item).execute(&state.db).await.unwrap();
        let missing: bool = sqlx::query_scalar("SELECT missing_since IS NOT NULL FROM media_files WHERE item_id=$1")
            .bind(new.movie_item).fetch_one(&state.db).await.unwrap();
        assert!(missing);
        remove_titles(&state).await;
        assert!(sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT 1 FROM items WHERE id=$1)")
            .bind(new.movie_item).fetch_one(&state.db).await.unwrap());

        sqlx::query("UPDATE media_files SET missing_since=now()-interval '2 days' WHERE item_id=$1")
            .bind(new.movie_item).execute(&state.db).await.unwrap();
        std::fs::remove_dir_all(&new_folder).unwrap();
        remove_titles(&state).await;
        assert!(sqlx::query_scalar::<_, bool>("SELECT EXISTS(SELECT 1 FROM items WHERE id=$1)")
            .bind(new.movie_item).fetch_one(&state.db).await.unwrap());

        std::fs::create_dir_all(&new_folder).unwrap();
        std::fs::write(new_folder.join("keep.txt"), "").unwrap();
        remove_titles(&state).await;
        let gone: (bool, bool, bool) = sqlx::query_as(
            "SELECT EXISTS(SELECT 1 FROM items WHERE id=$1),EXISTS(SELECT 1 FROM movie_works WHERE id=$2),EXISTS(SELECT 1 FROM items WHERE id=$3)",
        )
        .bind(new.movie_item).bind(new.movie).bind(new.episode_item)
        .fetch_one(&state.db).await.unwrap();
        assert_eq!(gone, (false, false, true));
        assert_eq!(
            states(&state, profile).await,
            vec![("episode:tmdb:tv:2:1x1".into(), true, false), ("movie:tmdb:movie:1".into(), true, true)]
        );
        assert_eq!(removed(&origin, &token).await, 1);

        let purge = Client::new()
            .request(Method::DELETE, format!("{origin}/api/v1/removed-titles"))
            .bearer_auth(&token)
            .send()
            .await
            .unwrap();
        assert_eq!(purge.status(), 204);
        assert_eq!(
            states(&state, profile).await,
            vec![("episode:tmdb:tv:2:1x1".into(), true, false)]
        );
        let saved: (i64, i64) = sqlx::query_as("SELECT (SELECT count(*) FROM watchlist WHERE profile_id=$1),(SELECT count(*) FROM collection_entries WHERE collection_id=$2)")
            .bind(profile).bind(collection).fetch_one(&state.db).await.unwrap();
        assert_eq!(saved, (0, 1));

        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)")
            .bind(profile).bind(new.episode_item).execute(&state.db).await.unwrap();
        sqlx::query("DELETE FROM sessions WHERE profile_id=$1").bind(profile).execute(&state.db).await.unwrap();
        sqlx::query("DELETE FROM profiles WHERE id=$1").bind(profile).execute(&state.db).await.unwrap();
        assert!(states(&state, profile).await.is_empty());
    })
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
