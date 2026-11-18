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

async fn page(app: &axum::Router, token: &str, path: &str) -> Value {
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
    let status = response.status();
    let bytes = to_bytes(response.into_body(), 1024 * 1024).await.unwrap();
    let value: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(status, 200, "{path}: {value}");
    value
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema"]
async fn title_ordering_keeps_missing_values_last_and_pages_through_ties() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.local_http = true;
    let state = media_server::connect(config, true).await.unwrap();
    let outcome = std::panic::AssertUnwindSafe(async {
        let account = auth::insert_account(&state, AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,
            username: "title-order-test".into(),
            password: Uuid::new_v4().simple().to_string(),
            admin: true,
            adult: true,
        }).await.unwrap();
        let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account).fetch_one(&state.db).await.unwrap();
        let (token, _) = auth::new_session(&state, account, profile, "Title ordering", false).await.unwrap();
        let library = Uuid::new_v4();
        sqlx::query("INSERT INTO libraries(id,name) VALUES($1,'Ordering')")
            .bind(library).execute(&state.db).await.unwrap();
        for (index, title, year, runtime) in [
            (1, "Alpha", Some(1990), Some(80)),
            (2, "Beta", Some(2020), Some(120)),
            (3, "Gamma", Some(2020), Some(120)),
            (4, "Missing A", None, None),
            (5, "Missing B", None, None),
        ] {
            let movie = Uuid::new_v4();
            let series = Uuid::new_v4();
            let movie_item = Uuid::new_v4();
            let series_item = Uuid::new_v4();
            let edition = Uuid::new_v4();
            let episode = Uuid::new_v4();
            for (item, kind) in [(movie_item, "movie"), (series_item, "series")] {
                sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,$3,$4,lower($4))")
                    .bind(item).bind(library).bind(kind).bind(title).execute(&state.db).await.unwrap();
            }
            sqlx::query("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title,year,external_ids) VALUES($1,$2,$3,$3,lower($3),$4,$5)")
                .bind(movie).bind(library).bind(title).bind(year)
                .bind(json!({"tmdb:movie":{"id":index.to_string(),"entity":"movie","locale":"en"}}))
                .execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO movie_editions(id,movie_id,library_id,identity_key) VALUES($1,$2,$3,'default')")
                .bind(edition).bind(movie).bind(library).execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO movie_items(item_id,library_id,movie_id,edition_id) VALUES($1,$2,$3,$4)")
                .bind(movie_item).bind(library).bind(movie).bind(edition).execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO tv_series(id,library_id,identity_key,title,sort_title,kind,external_ids) VALUES($1,$2,$3,$3,lower($3),'series',$4)")
                .bind(series).bind(library).bind(title)
                .bind(json!({"tmdb:tv":{"id":index.to_string(),"entity":"tv","locale":"en"}}))
                .execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO tv_episodes(id,library_id,series_id,absolute_number) VALUES($1,$2,$3,1)")
                .bind(episode).bind(library).bind(series).execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO tv_episode_items(episode_id,item_id,library_id) VALUES($1,$2,$3)")
                .bind(episode).bind(series_item).bind(library).execute(&state.db).await.unwrap();
            for entity in ["movie", "tv"] {
                if index <= 3 {
                    let imdb = format!("tt{index:07}");
                    sqlx::query("INSERT INTO title_imdb_ids(entity,tmdb_id,imdb_id) VALUES($1,$2,$3)")
                        .bind(entity).bind(index.to_string()).bind(&imdb).execute(&state.db).await.unwrap();
                    sqlx::query("INSERT INTO title_ratings(entity,imdb_id,ratings) VALUES($1,$2,$3)")
                        .bind(entity).bind(&imdb).bind(json!([
                            {"source":"imdb","value":if index == 1 {9} else {8},"scale":10,"votes":123},
                            {"source":"rotten_tomatoes","value":if index == 1 {50} else {90},"scale":100,"votes":null},
                            {"source":"metacritic","value":if index == 1 {100} else {50},"scale":100,"votes":null}
                        ])).execute(&state.db).await.unwrap();
                }
                sqlx::query("INSERT INTO title_details(provider,entity,provider_id,details,fetched_at) VALUES('tmdb',$1,$2,$3,now())")
                    .bind(entity).bind(index.to_string())
                    .bind(json!({"runtime":runtime,"release_date":year.map(|year|format!("{year}-01-01")),
                        "rating": if runtime.is_some() {Some(if index == 1 {6.0} else {8.0})} else {None},
                        "ratings": if runtime.is_some() {json!([{"source":"tmdb","value":if index == 1 {6.0} else {8.0},"scale":10,"votes":10}])} else {json!([])}
                    })).execute(&state.db).await.unwrap();
            }
        }
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration) SELECT $1,id,10,100 FROM items WHERE library_id=$2 AND title='Gamma'")
            .bind(profile).bind(library).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO favorites(profile_id,item_id) SELECT $1,id FROM items WHERE library_id=$2 AND title='Beta'")
            .bind(profile).bind(library).execute(&state.db).await.unwrap();
        let app = media_server::router(state.clone());
        for route in ["/api/v1/movies", "/api/v1/television/series"] {
            for (sort, expected) in [
                ("added&order=asc", vec!["Alpha","Beta","Gamma","Missing A","Missing B"]),
                ("watched", vec!["Gamma","Alpha","Beta","Missing A","Missing B"]),
                ("year&order=asc", vec!["Alpha","Beta","Gamma","Missing A","Missing B"]),
                ("year", vec!["Beta","Gamma","Alpha","Missing A","Missing B"]),
                ("runtime", vec!["Alpha","Beta","Gamma","Missing A","Missing B"]),
                ("runtime&order=desc", vec!["Beta","Gamma","Alpha","Missing A","Missing B"]),
                ("rating_tmdb", vec!["Beta","Gamma","Alpha","Missing A","Missing B"]),
                ("rating_tmdb&order=asc", vec!["Alpha","Beta","Gamma","Missing A","Missing B"]),
                ("rating_imdb", vec!["Alpha","Beta","Gamma","Missing A","Missing B"]),
                ("rating_rotten_tomatoes", vec!["Beta","Gamma","Alpha","Missing A","Missing B"]),
                ("rating_metacritic", vec!["Alpha","Beta","Gamma","Missing A","Missing B"]),
                ("title", vec!["Alpha","Beta","Gamma","Missing A","Missing B"]),
                ("title&order=desc", vec!["Missing B","Missing A","Gamma","Beta","Alpha"]),
            ] {
                let base = format!("{route}?library_id={library}&sort={sort}");
                let full = page(&app, &token, &base).await;
                let titles: Vec<_> = full["items"].as_array().unwrap().iter().map(|item|item["title"].as_str().unwrap()).collect();
                assert_eq!(titles, expected, "{route} {sort}");
                let mut cursor = String::new();
                let mut actual = Vec::new();
                for _ in 0..6 {
                    let next = page(&app, &token, &format!("{base}&limit=1{cursor}")).await;
                    actual.extend(next["items"].as_array().unwrap().iter().map(|item|item["title"].as_str().unwrap().to_owned()));
                    match next["next_cursor"].as_str() {
                        Some(id) => cursor = format!("&cursor={id}"),
                        None => break,
                    }
                }
                assert_eq!(actual, expected, "pagination {route} {sort}");
            }
            for (refine, expected) in [
                (json!({"rating_min":7}), vec!["Beta","Gamma"]),
                (json!({"runtime_max":100}), vec!["Alpha"]),
                (json!({"runtime_min":100,"favorites":true}), vec!["Beta"]),
            ] {
                let encoded: String = url::form_urlencoded::byte_serialize(refine.to_string().as_bytes()).collect();
                let base = format!("{route}?library_id={library}&refine={encoded}");
                let mut cursor = String::new();
                let mut actual = Vec::new();
                for _ in 0..4 {
                    let next = page(&app, &token, &format!("{base}&limit=1{cursor}")).await;
                    actual.extend(next["items"].as_array().unwrap().iter().map(|item|item["title"].as_str().unwrap().to_owned()));
                    match next["next_cursor"].as_str() {
                        Some(id) => cursor = format!("&cursor={id}"),
                        None => break,
                    }
                }
                assert_eq!(actual, expected, "refine {route} {refine}");
            }
            let result = app.clone().oneshot(Request::builder()
                .uri(format!("{route}?sort=invalid")).header("Authorization", format!("Bearer {token}"))
                .body(Body::empty()).unwrap()).await.unwrap();
            assert_eq!(result.status(),400);
        }
        let gamma: Uuid = sqlx::query_scalar("SELECT id FROM movie_works WHERE library_id=$1 AND title='Gamma'")
            .bind(library).fetch_one(&state.db).await.unwrap();
        sqlx::query("INSERT INTO movie_metadata_links(movie_id,imdb_id) VALUES($1,'tt9999999')")
            .bind(gamma).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO title_ratings(entity,imdb_id,ratings) VALUES('movie','tt9999999',$1)")
            .bind(json!([{"source":"imdb","value":10,"scale":10,"votes":42}])).execute(&state.db).await.unwrap();
        let linked = page(&app,&token,&format!("/api/v1/movies/{gamma}/metadata-links")).await;
        assert_eq!(linked["tmdb_id"],"3");
        assert_eq!(linked["imdb_id"],"tt9999999");
        let detail = page(&app,&token,&format!("/api/v1/movies/{gamma}")).await;
        assert_eq!(detail["details"]["ratings"][1]["value"].as_f64(),Some(10.0));
        assert_eq!(detail["movie"]["external_ids"]["tmdb:movie"]["id"],"3");
        let sorted = page(&app,&token,&format!("/api/v1/movies?library_id={library}&sort=rating_imdb")).await;
        assert_eq!(sorted["items"][0]["id"],gamma.to_string());
        let response = app.clone().oneshot(Request::builder().method("PUT")
            .uri(format!("/api/v1/movies/{gamma}/metadata-links")).header("Authorization",format!("Bearer {token}"))
            .header("Content-Type","application/json").body(Body::from(r#"{"imdb_id":"bad"}"#)).unwrap()).await.unwrap();
        assert_eq!(response.status(),400);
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
