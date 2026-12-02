use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use uuid::Uuid;

struct Browser {
    client: Client,
    origin: String,
    cookie: String,
    identity: Value,
}
impl Browser {
    async fn login(origin: &str, username: &str, password: &str) -> Self {
        let client = Client::new();
        let response = client
            .post(format!("{origin}/api/v1/auth/login"))
            .json(&json!({"username":username,"password":password}))
            .send()
            .await
            .unwrap();
        assert_eq!(response.status(), 200);
        let cookie = response.headers()["set-cookie"]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap()
            .to_owned();
        Self {
            client,
            origin: origin.into(),
            cookie,
            identity: response.json().await.unwrap(),
        }
    }
    async fn call(&self, method: Method, path: &str, body: Value) -> Response {
        self.client
            .request(method, format!("{}{path}", self.origin))
            .header("Cookie", &self.cookie)
            .header("X-CSRF-Token", self.identity["csrf"].as_str().unwrap())
            .json(&body)
            .send()
            .await
            .unwrap()
    }
    async fn value(&self, method: Method, path: &str, body: Value) -> Value {
        let response = self.call(method, path, body).await;
        let status = response.status();
        let value: Value = response.json().await.unwrap();
        assert_eq!(status, 200, "{path}: {value}");
        value
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema"]
async fn collections_ordering_revisions_watchlists_and_protected_profile_isolation() {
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
    let password = Uuid::new_v4().simple().to_string();
    for (username, admin, adult) in [("collector", true, true), ("viewer", false, false)] {
        auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: username.into(),
                password: password.clone(),
                admin,
                adult,
            },
        )
        .await
        .unwrap();
    }
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state))
            .await
            .unwrap()
    });
    let outcome=std::panic::AssertUnwindSafe(async{
        let browser=Browser::login(&origin,"collector",&password).await;let viewer=Browser::login(&origin,"viewer",&password).await;
        let library=Uuid::new_v4();let other_library=Uuid::new_v4();let series_library=Uuid::new_v4();let music_library=Uuid::new_v4();
        for (id,kind) in [(library,"movie"),(other_library,"movie"),(series_library,"series"),(music_library,"music")] {sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,$2) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,$3,$4,(CASE $3 WHEN 'movie' THEN 'movies/tv' WHEN 'series' THEN 'series/tv' WHEN 'anime' THEN 'series/anime' WHEN 'music' THEN 'music' WHEN 'book' THEN 'books/books' WHEN 'children' THEN 'books/children' WHEN 'comic' THEN 'books/comics' WHEN 'manga' THEN 'books/manga' END),$4 FROM library").bind(id).bind(id.to_string()).bind(kind).bind(root.path().join(id.to_string()).to_string_lossy().as_ref()).execute(&state.db).await.unwrap();}
        let a=Uuid::new_v4();let b=Uuid::new_v4();let other=Uuid::new_v4();
        for (id,lib,title) in [(a,library,"Alpha"),(b,library,"Beta"),(other,other_library,"Other")] {sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie',$3,$3)").bind(id).bind(lib).bind(title).execute(&state.db).await.unwrap();}
        let mut movies=Vec::new();
        for (item,title) in [(a,"Alpha"),(b,"Beta")] {let movie=Uuid::new_v4();let edition=Uuid::new_v4();sqlx::query("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title) VALUES($1,$2,$3,$3,lower($3))").bind(movie).bind(library).bind(title).execute(&state.db).await.unwrap();sqlx::query("INSERT INTO movie_editions(id,movie_id,library_id,identity_key) VALUES($1,$2,$3,'default')").bind(edition).bind(movie).bind(library).execute(&state.db).await.unwrap();sqlx::query("INSERT INTO movie_items(item_id,library_id,movie_id,edition_id) VALUES($1,$2,$3,$4)").bind(item).bind(library).bind(movie).bind(edition).execute(&state.db).await.unwrap();movies.push(movie);}
        let movie=json!({"type":"movie","id":movies[0]});
        let series=Uuid::new_v4();sqlx::query("INSERT INTO tv_series(id,library_id,identity_key,title,sort_title,kind) VALUES($1,$2,'fixture','Series','series','series')").bind(series).bind(series_library).execute(&state.db).await.unwrap();
        let group=Uuid::new_v4();let release=Uuid::new_v4();sqlx::query("INSERT INTO music_release_groups(id,library_id,identity_key,title) VALUES($1,$2,'fixture','Album')").bind(group).bind(music_library).execute(&state.db).await.unwrap();sqlx::query("INSERT INTO music_releases(id,library_id,group_id,identity_key,source_fields) VALUES($1,$2,$3,'fixture','{\"title\":\"Album\"}')").bind(release).bind(music_library).bind(group).execute(&state.db).await.unwrap();
        let target=|id|json!({"type":"item","id":id});
        let created=browser.value(Method::POST,"/api/v1/collections",json!({"library_id":library,"name":"Films"})).await;let route=format!("/api/v1/collections/{}",created["id"].as_str().unwrap());
        let entry_route=format!("{route}/entries");
        let edit=|revision,action|browser.call(Method::POST,&entry_route,json!({"revision":revision,"action":action}));
        assert_eq!(edit(1,json!({"type":"add","target":target(other)})).await.status(),400);
        assert_eq!(edit(1,json!({"type":"add","target":target(a)})).await.status(),200);
        assert_eq!(edit(1,json!({"type":"add","target":target(b)})).await.status(),409);
        assert_eq!(edit(2,json!({"type":"add","target":target(a)})).await.status(),409);
        assert_eq!(edit(2,json!({"type":"add","target":target(b)})).await.status(),200);
        let first=browser.value(Method::GET,&format!("{route}/entries?limit=1"),Value::Null).await;assert_eq!(first["items"][0]["choice"]["title"],"Alpha");assert_eq!(first["collection"]["entry_count"],2);assert_eq!(first["items"][0]["choice"]["available"],false);
        let next_path=format!("{route}/entries?limit=1&revision=3&cursor={}",first["next_cursor"].as_str().unwrap());let second=browser.value(Method::GET,&next_path,Value::Null).await;assert_eq!(second["items"][0]["choice"]["title"],"Beta");
        assert_eq!(edit(3,json!({"type":"move","entry_id":second["items"][0]["id"],"before_id":first["items"][0]["id"]})).await.status(),200);assert_eq!(browser.call(Method::GET,&next_path,Value::Null).await.status(),409);
        let reordered=browser.value(Method::GET,&format!("{route}/entries"),Value::Null).await;assert_eq!(reordered["items"][0]["choice"]["title"],"Beta");
        assert_eq!(browser.call(Method::PUT,&route,json!({"name":"Revised films","revision":4})).await.status(),200);assert_eq!(browser.call(Method::DELETE,&route,json!({"revision":4})).await.status(),409);
        let choices=browser.value(Method::GET,&format!("/api/v1/collections/choices?library_id={library}&kind=movie&limit=1"),Value::Null).await;assert_eq!(choices["items"][0]["title"],"Alpha");let more=browser.value(Method::GET,&format!("/api/v1/collections/choices?library_id={library}&kind=movie&cursor={}",choices["next_cursor"].as_str().unwrap()),Value::Null).await;assert_eq!(more["items"][0]["title"],"Beta");
        for saved in [true,true] {assert_eq!(browser.call(Method::PUT,"/api/v1/watchlist",json!({"target":movie,"saved":saved})).await.status(),204);}
        assert!(!browser.call(Method::PUT,"/api/v1/watchlist",json!({"target":target(a),"saved":true})).await.status().is_success());
        assert_eq!(browser.value(Method::GET,"/api/v1/watchlist",Value::Null).await["items"].as_array().unwrap().len(),1);
        assert_eq!(browser.call(Method::PUT,"/api/v1/watchlist",json!({"target":{"type":"series","id":series},"saved":true})).await.status(),204);
        assert!(!browser.call(Method::PUT,"/api/v1/watchlist",json!({"target":{"type":"release","id":release},"saved":true})).await.status().is_success());
        let series_only=browser.value(Method::GET,"/api/v1/watchlist?kind=series",Value::Null).await;assert_eq!(series_only["items"].as_array().unwrap().len(),1);assert_eq!(series_only["items"][0]["choice"]["target"]["type"],"series");
        let by_title=browser.value(Method::GET,"/api/v1/watchlist?sort=title&limit=1",Value::Null).await;assert_eq!(by_title["items"][0]["choice"]["title"],"Alpha");
        let next_title=browser.value(Method::GET,&format!("/api/v1/watchlist?sort=title&cursor={}",by_title["next_cursor"].as_str().unwrap()),Value::Null).await;assert_eq!(next_title["items"][0]["choice"]["title"],"Series");
        assert_eq!(browser.value(Method::GET,"/api/v1/watchlist?query=alp",Value::Null).await["items"].as_array().unwrap().len(),1);
        assert!(browser.value(Method::GET,"/api/v1/watchlist?available=true",Value::Null).await["items"].as_array().unwrap().is_empty());
        assert_eq!(browser.value(Method::GET,&format!("/api/v1/movies/{}",movies[0]),Value::Null).await["movie"]["watchlisted"],true);
        let saved_series=browser.value(Method::POST,"/api/v1/collections",json!({"library_id":series_library,"name":"Shows"})).await;
        assert_eq!(browser.call(Method::POST,&format!("/api/v1/collections/{}/entries",saved_series["id"].as_str().unwrap()),json!({"revision":1,"action":{"type":"add","target":{"type":"series","id":series}}})).await.status(),200);
        let albums=browser.value(Method::POST,"/api/v1/collections",json!({"library_id":music_library,"name":"Albums"})).await;
        assert_eq!(browser.call(Method::POST,&format!("/api/v1/collections/{}/entries",albums["id"].as_str().unwrap()),json!({"revision":1,"action":{"type":"add","target":{"type":"release","id":release}}})).await.status(),200);
        assert_eq!(viewer.call(Method::GET,&format!("{route}/entries"),Value::Null).await.status(),404);
        assert_eq!(viewer.call(Method::GET,&format!("{route}/entries"),Value::Null).await.status(),404);assert!(viewer.value(Method::GET,"/api/v1/watchlist",Value::Null).await["items"].as_array().unwrap().is_empty());
        assert_eq!(viewer.call(Method::PUT,"/api/v1/watchlist",json!({"target":movie,"saved":true})).await.status(),204);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        let hidden=browser.value(Method::GET,"/api/v1/collections",Value::Null).await;assert!(!hidden["items"].as_array().unwrap().iter().any(|c|c["id"]==created["id"]));
        assert_eq!(browser.call(Method::GET,&format!("{route}/entries"),Value::Null).await.status(),404);assert_eq!(browser.call(Method::PUT,"/api/v1/watchlist",json!({"target":movie,"saved":false})).await.status(),404);
        assert_eq!(browser.call(Method::PUT,"/api/v1/protected/pin",json!({"pin":"123456","password":password})).await.status(),204);
        assert_eq!(browser.call(Method::POST,"/api/v1/protected/unlock",json!({"pin":"123456"})).await.status(),200);assert_eq!(browser.value(Method::GET,&format!("{route}/entries"),Value::Null).await["collection"]["protected"],true);
        assert_eq!(edit(5,json!({"type":"remove","entry_id":first["items"][0]["id"]})).await.status(),200);assert_eq!(browser.call(Method::DELETE,&route,json!({"revision":6})).await.status(),204);
        assert!(viewer.value(Method::GET,"/api/v1/watchlist",Value::Null).await["items"].as_array().unwrap().is_empty());
    }).catch_unwind().await;
    server.abort();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic)
    }
}
