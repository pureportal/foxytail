use axum::{
    body::{Body, to_bytes},
    http::Request,
};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
};
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

async fn get(app: &axum::Router, token: &str, path: &str) -> (u16, Value) {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(path)
                .header("Authorization", format!("Bearer {token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status().as_u16();
    let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
    (status, serde_json::from_slice(&bytes).unwrap())
}

async fn ok(app: &axum::Router, token: &str, path: &str) -> Value {
    let (status, value) = get(app, token, path).await;
    assert_eq!(status, 200, "{path}: {value}");
    value
}

fn ids(value: &Value) -> Vec<&str> {
    value["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| entry["id"].as_str().unwrap())
        .collect()
}

fn order<'a>(detail: &'a Value, key: &str) -> Vec<(Option<&'a str>, Vec<&'a str>)> {
    detail["orders"]
        .as_array()
        .unwrap()
        .iter()
        .find(|order| order["key"] == key)
        .unwrap_or_else(|| panic!("missing {key} order"))["groups"]
        .as_array()
        .unwrap()
        .iter()
        .map(|group| {
            (
                group["label"].as_str(),
                group["parts"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|part| part.as_str().unwrap())
                    .collect(),
            )
        })
        .collect()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema"]
async fn franchises_combine_provider_collections_universes_and_watch_orders() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.local_http = true;
    let state = media_server::connect(config, true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = auth::insert_account(&state, AccountInput { name: "franchise-test".into(), child: false, birth_year: None, rating_offset: 0, admin: true, adult: true }).await.unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account).fetch_one(&state.db).await.unwrap();
        let (token, _) = auth::new_session(&state, account, profile, "Franchises", false).await.unwrap();
        let library = Uuid::new_v4();
        sqlx::query("INSERT INTO libraries(id,name) VALUES($1,'Franchises')")
            .bind(library).execute(&state.db).await.unwrap();
        let mut movies = std::collections::HashMap::new();
        for (tmdb, title) in [("11", "Star Wars"), ("1891", "The Empire Strikes Back"), ("1858", "Transformers")] {
            let movie = Uuid::new_v4();
            let item = Uuid::new_v4();
            let edition = Uuid::new_v4();
            sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie',$3,lower($3))")
                .bind(item).bind(library).bind(title).execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title,external_ids) VALUES($1,$2,$3,$3,lower($3),$4)")
                .bind(movie).bind(library).bind(title)
                .bind(json!({"tmdb:movie":{"id":tmdb,"entity":"movie","locale":"en-US"}}))
                .execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO movie_editions(id,movie_id,library_id,identity_key) VALUES($1,$2,$3,'default')")
                .bind(edition).bind(movie).bind(library).execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO movie_items(item_id,library_id,movie_id,edition_id) VALUES($1,$2,$3,$4)")
                .bind(item).bind(library).bind(movie).bind(edition).execute(&state.db).await.unwrap();
            let collection = if tmdb == "1858" { "8650" } else { "10" };
            sqlx::query("INSERT INTO title_details(provider,entity,provider_id,details,collection_id) VALUES('tmdb','movie',$1,'{}',$2)")
                .bind(tmdb).bind(collection).execute(&state.db).await.unwrap();
            movies.insert(tmdb, (movie, item));
        }
        sqlx::query("INSERT INTO progress(profile_id,item_id,watched) VALUES($1,$2,true)")
            .bind(profile).bind(movies["11"].1).execute(&state.db).await.unwrap();
        let series = Uuid::new_v4();
        let episode = Uuid::new_v4();
        let episode_item = Uuid::new_v4();
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'series','The Mandalorian','the mandalorian')")
            .bind(episode_item).bind(library).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO tv_series(id,library_id,identity_key,title,sort_title,kind,external_ids) VALUES($1,$2,'mandalorian','The Mandalorian','the mandalorian','series',$3)")
            .bind(series).bind(library)
            .bind(json!({"tmdb:tv":{"id":"82856","entity":"tv","locale":"en-US"}}))
            .execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO tv_episodes(id,library_id,series_id,absolute_number) VALUES($1,$2,$3,1)")
            .bind(episode).bind(library).bind(series).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO tv_episode_items(episode_id,item_id,library_id) VALUES($1,$2,$3)")
            .bind(episode).bind(episode_item).bind(library).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO tmdb_collections(provider_id,name,overview,poster,parts) VALUES('10','Star Wars Collection','A galaxy far away.','collection.jpg',ARRAY['movie:11','movie:1891','movie:1892','movie:1893']),('8650','Transformers Collection',NULL,NULL,ARRAY['movie:1858','movie:8373','movie:424783'])")
            .execute(&state.db).await.unwrap();
        for (entity, id, title, date) in [
            ("movie", "11", "Star Wars", "1977-05-25"),
            ("movie", "1891", "The Empire Strikes Back", "1980-05-20"),
            ("movie", "1892", "Return of the Jedi", "1983-05-25"),
            ("movie", "1893", "Star Wars: Episode I - The Phantom Menace", "1999-05-19"),
            ("movie", "1858", "Transformers", "2007-06-27"),
            ("movie", "8373", "Transformers: Future", "2099-01-01"),
            ("movie", "424783", "Bumblebee", "2018-12-15"),
            ("tv", "82856", "The Mandalorian", "2019-11-12"),
        ] {
            sqlx::query("INSERT INTO tmdb_titles(entity,provider_id,title,release_date,poster) VALUES($1,$2,$3,$4::date,$2||'.jpg')")
                .bind(entity).bind(id).bind(title).bind(date).execute(&state.db).await.unwrap();
        }
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,provider,external_id,status) VALUES($1,$2,'movie','Return of the Jedi','tmdb:movie','1892','monitoring')")
            .bind(Uuid::new_v4()).bind(profile).execute(&state.db).await.unwrap();
        let app = media_server::router(state.clone()).unwrap();

        let list = ok(&app, &token, "/api/v1/franchises").await;
        assert_eq!(ids(&list), ["universe-star-wars", "collection-10", "collection-8650"], "{list}");
        assert_eq!(list["items"][0]["kind"], "universe");
        assert_eq!(list["items"][0]["partCount"], 5);
        assert_eq!(list["items"][0]["movieCount"], 4);
        assert_eq!(list["items"][0]["seriesCount"], 1);
        assert_eq!(list["items"][0]["ownedCount"], 3);
        assert_eq!(list["items"][0]["poster"], "11.jpg");
        assert_eq!(list["items"][1]["partCount"], 4);
        assert_eq!(list["items"][1]["movieCount"], 4);
        assert_eq!(list["items"][1]["seriesCount"], 0);
        assert_eq!(list["items"][1]["ownedCount"], 2);
        assert_eq!(list["items"][1]["watchedCount"], 1);
        assert_eq!(list["items"][1]["started"], true);
        assert_eq!(list["items"][1]["poster"], "collection.jpg");
        assert_eq!(list["items"][2]["partCount"], 2);
        assert_eq!(list["items"][2]["started"], false);

        let transformers = movies["1858"].0;
        let filtered = ok(&app, &token, &format!("/api/v1/franchises?movieId={transformers}")).await;
        assert_eq!(ids(&filtered), ["collection-8650"]);
        let filtered = ok(&app, &token, &format!("/api/v1/franchises?seriesId={series}")).await;
        assert_eq!(ids(&filtered), ["universe-star-wars"]);
        let (status, _) = get(&app, &token, &format!("/api/v1/franchises?movieId={transformers}&seriesId={series}")).await;
        assert_eq!(status, 422);

        let saga = ok(&app, &token, "/api/v1/franchises/collection-10").await;
        assert_eq!(saga["overview"], "A galaxy far away.");
        assert_eq!(order(&saga, "release"), [(None, vec!["movie:11", "movie:1891", "movie:1892", "movie:1893"])]);
        assert_eq!(order(&saga, "story"), [
            (Some("Prequel trilogy"), vec!["movie:1893"]),
            (Some("Original trilogy"), vec!["movie:11", "movie:1891", "movie:1892"]),
        ]);
        assert_eq!(order(&saga, "machete"), [(None, vec!["movie:11", "movie:1891", "movie:1892"])]);
        assert_eq!(saga["related"], json!([{"id":"universe-star-wars","kind":"universe","name":"Star Wars"}]));
        let parts = saga["parts"].as_array().unwrap();
        assert_eq!(parts[0]["movie"]["watched"], true);
        assert_eq!(parts[0]["movie"]["id"], movies["11"].0.to_string());
        assert!(parts[2]["movie"].is_null());
        assert_eq!(parts[2]["request"]["status"], "monitoring");
        assert_eq!(parts[2]["releaseDate"], "1983-05-25");

        let universe = ok(&app, &token, "/api/v1/franchises/universe-star-wars").await;
        assert_eq!(order(&universe, "story"), [
            (Some("Fall of the Jedi"), vec!["movie:1893"]),
            (Some("Age of Rebellion"), vec!["movie:11", "movie:1891", "movie:1892"]),
            (Some("The New Republic"), vec!["tv:82856"]),
        ]);
        let mandalorian = universe["parts"].as_array().unwrap().iter().find(|part| part["key"] == "tv:82856").unwrap();
        assert_eq!(mandalorian["series"]["id"], series.to_string());
        assert_eq!(universe["related"][0]["id"], "collection-10");

        let robots = ok(&app, &token, "/api/v1/franchises/collection-8650").await;
        assert_eq!(order(&robots, "release"), [
            (None, vec!["movie:1858", "movie:424783"]),
            (Some("Upcoming"), vec!["movie:8373"]),
        ]);
        assert_eq!(order(&robots, "story"), [(None, vec!["movie:424783", "movie:1858", "movie:8373"])]);

        let (status, _) = get(&app, &token, "/api/v1/franchises/universe-marvel-cinematic-universe").await;
        assert_eq!(status, 404);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
            .bind(library).execute(&state.db).await.unwrap();
        assert_eq!(ok(&app, &token, "/api/v1/franchises").await["items"], json!([]));
    }).catch_unwind().await;
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "DROP SCHEMA \"{schema}\" CASCADE"
    )))
    .execute(&state.db)
    .await
    .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
