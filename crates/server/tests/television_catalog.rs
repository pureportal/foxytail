use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::sync::Arc;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn television_scanning_mapping_navigation_review_and_privacy() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "admin".into(),
            password: "Television catalog password".into(),
            admin: true,
            adult: true,
        },
    )
    .await
    .unwrap();
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state))
            .await
            .unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let login = client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"admin","password":"Television catalog password"})).send().await.unwrap();
        assert_eq!(login.status(),200);
        let cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity: Value = login.json().await.unwrap();
        let call = |method,path:String,body:Value| client.request(method,format!("{origin}{path}")).header("Cookie",&cookie).header("X-CSRF-Token",identity["csrf"].as_str().unwrap()).json(&body).send();
        let media = directory.path().join("media");
        let root = media.join("Series").join("TV");
        let season = root.join("season-one");
        tokio::fs::create_dir_all(&season).await.unwrap();
        let original = season.join("combined.mkv");
        assert!(tokio::process::Command::new(&state.config.ffmpeg).args(["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","testsrc2=size=64x64:rate=10:duration=4","-c:v","libx264"]).arg(&original).status().await.unwrap().success());
        tokio::fs::write(root.join("tvshow.nfo"),"<tvshow><title>Test Series</title><uniqueid type='tmdb'>42</uniqueid></tvshow>").await.unwrap();
        for (name,details) in [
            ("combined","<season>1</season><episode>1</episode><episode>2</episode><absolute_episode>1</absolute_episode><absolute_episode>2</absolute_episode>"),
            ("alternate","<season>1</season><episode>1</episode><absolute_episode>1</absolute_episode>"),
            ("third","<season>1</season><episode>3</episode><absolute_episode>3</absolute_episode>"),
            ("special","<season>0</season><episode>1</episode><absolute_episode>4</absolute_episode>"),
            ("absolute","<absolute_episode>5</absolute_episode>"),
        ] {
            let path = season.join(format!("{name}.mkv"));
            if path != original { tokio::fs::copy(&original,&path).await.unwrap(); }
            tokio::fs::write(path.with_extension("nfo"),format!("<episodedetails><title>{name}</title>{details}</episodedetails>")).await.unwrap();
        }
        tokio::fs::copy(&original,season.join("ambiguous-S01E06.S02E06.mkv")).await.unwrap();
        let fingerprint = jobs::fingerprint(&original).await.unwrap();
        let response = call(Method::POST,"/api/v1/libraries".into(),json!({"name":"TV","roots":[{"folder":media}]})).await.unwrap();
        assert_eq!(response.status(),200);
        let library: Value = response.json().await.unwrap();
        let library_id: Uuid = library["id"].as_str().unwrap().parse().unwrap();
        jobs::scan_library(&state,library_id).await.unwrap();
        let response = call(Method::GET,"/api/v1/television/series".into(),Value::Null).await.unwrap();
        assert_eq!(response.status(),200);
        let list: Value = response.json().await.unwrap();
        assert_eq!(list["items"].as_array().unwrap().len(),1);
        let series = list["items"][0].clone();
        assert_eq!(series["episode_count"],5);
        assert_eq!(series["available_count"],5);
        let series_id = series["id"].as_str().unwrap();
        assert_ne!(series_id,"42");
        let route = format!("/api/v1/television/series/{series_id}");
        let detail: Value = call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(detail["seasons"][0]["number"],0);
        assert_eq!(detail["seasons"][1]["episode_count"],3);
        let mut episodes = Vec::new();
        let mut cursor = String::new();
        loop {
            let response = call(Method::GET,format!("{route}/episodes?season=1&limit=1{cursor}"),Value::Null).await.unwrap();
            assert_eq!(response.status(),200);
            let page: Value = response.json().await.unwrap();
            episodes.extend(page["items"].as_array().unwrap().iter().cloned());
            if let Some(next) = page["next_cursor"].as_str() { cursor = format!("&cursor={next}"); } else { break; }
        }
        assert_eq!(episodes.len(),3);
        assert_eq!(episodes[0]["number"],1);
        assert_eq!(episodes[0]["versions"].as_array().unwrap().len(),2);
        assert_eq!(episodes[1]["number"],2);
        let expected_body=json!({"revision":0,"episodes":[{"season":1,"number":4,"absolute_number":99,"title":"Upcoming fourth","air_date":"2100-01-01"}]});
        assert_eq!(call(Method::PUT,format!("{route}/expected"),expected_body.clone()).await.unwrap().status(),204);
        assert_eq!(call(Method::PUT,format!("{route}/expected"),expected_body).await.unwrap().status(),409);
        let coverage:Value=call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(coverage["series"]["episode_count"],6);
        assert_eq!(coverage["series"]["available_count"],5);
        let expected_page:Value=call(Method::GET,format!("{route}/episodes?season=1"),Value::Null).await.unwrap().json().await.unwrap();
        let missing=expected_page["items"].as_array().unwrap().last().unwrap();
        assert_eq!(missing["number"],4);
        assert_eq!(missing["title"],"Upcoming fourth");
        assert_eq!(missing["release_pending"],true);
        assert!(missing["versions"].as_array().unwrap().is_empty());
        assert_eq!(call(Method::PUT,format!("/api/v1/television/episodes/{}/watched",missing["id"].as_str().unwrap()),json!({"watched":true})).await.unwrap().status(),409);
        let entry=|number:i32,members:Value,special:bool|json!({"id":null,"season":2,"number":number,"title":format!("Display {number}"),"special":special,"episode_ids":members});
        let ordered=json!({"name":"Story order","revision":0,"entries":[entry(1,json!([episodes[2]["id"]]),false),entry(2,json!([episodes[0]["id"],episodes[1]["id"]]),false),entry(3,json!([episodes[0]["id"]]),false),entry(4,json!([missing["id"]]),false)]});
        let created=call(Method::POST,format!("{route}/orders"),ordered).await.unwrap();
        assert_eq!(created.status(),200);
        let order:Value=created.json().await.unwrap();
        let order_id=order["id"].as_str().unwrap();
        let custom_path=format!("{route}/episodes?order_id={order_id}&order_revision=1");
        let mut custom_rows=Vec::new();
        let mut cursor=String::new();
        loop {
            let response=call(Method::GET,format!("{custom_path}&limit=1{cursor}"),Value::Null).await.unwrap();
            assert_eq!(response.status(),200);
            let page:Value=response.json().await.unwrap();
            custom_rows.extend(page["items"].as_array().unwrap().iter().cloned());
            if let Some(next)=page["next_cursor"].as_str(){cursor=format!("&cursor={next}");}else{break;}
        }
        assert_eq!(custom_rows.len(),5);
        assert_eq!(custom_rows[0]["id"],episodes[2]["id"]);
        assert_eq!(custom_rows[1]["display_number"],2);
        assert_eq!(custom_rows[2]["display_number"],2);
        assert_eq!(custom_rows[1]["id"],custom_rows[3]["id"]);
        assert_ne!(custom_rows[1]["occurrence_id"],custom_rows[3]["occurrence_id"]);
        assert_eq!(call(Method::GET,format!("{route}/episodes?order=aired&order_id={order_id}"),Value::Null).await.unwrap().status(),400);
        assert_eq!(call(Method::GET,format!("{route}/episodes?order_id={order_id}&cursor={}",custom_rows[0]["occurrence_id"].as_str().unwrap()),Value::Null).await.unwrap().status(),400);
        assert_eq!(call(Method::PUT,format!("{route}/order"),json!({"basis":null,"order_id":order_id})).await.unwrap().status(),204);
        let selected:Value=call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(selected["selected_order"]["order_id"],order_id);
        assert_eq!(selected["seasons"][0]["number"],2);
        let reordered:Value=call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(reordered["episode"]["id"],episodes[2]["id"]);
        assert_eq!(call(Method::DELETE,format!("/api/v1/television/orders/{order_id}"),Value::Null).await.unwrap().status(),409);
        let mut definition:Value=call(Method::GET,format!("/api/v1/television/orders/{order_id}"),Value::Null).await.unwrap().json().await.unwrap();
        definition["entries"].as_array_mut().unwrap().swap(0,1);
        assert_eq!(call(Method::PUT,format!("/api/v1/television/orders/{order_id}"),definition.clone()).await.unwrap().status(),204);
        assert_eq!(call(Method::PUT,format!("/api/v1/television/orders/{order_id}"),definition).await.unwrap().status(),409);
        let history:Value=call(Method::GET,format!("/api/v1/television/orders/{order_id}/history"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(history["items"].as_array().unwrap().len(),1);
        assert_eq!(call(Method::POST,format!("/api/v1/television/orders/{order_id}/history/{}/restore",history["items"][0]["id"]),json!({"revision":2})).await.unwrap().status(),204);
        let restored:Value=call(Method::GET,format!("{route}/episodes?order_id={order_id}&order_revision=3"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(restored["items"][0]["id"],episodes[2]["id"]);
        assert_eq!(call(Method::GET,custom_path,Value::Null).await.unwrap().status(),409);
        assert_eq!(call(Method::PUT,format!("{route}/order"),json!({"basis":"aired","order_id":null})).await.unwrap().status(),204);
        assert_eq!(call(Method::PUT,format!("{route}/expected"),json!({"revision":1,"episodes":[]})).await.unwrap().status(),204);
        let history:Value=call(Method::GET,format!("{route}/expected/history"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(call(Method::POST,format!("{route}/expected/history/{}/restore",history["items"][0]["id"]),json!({"revision":2})).await.unwrap().status(),204);
        let restored:Value=call(Method::GET,format!("{route}/expected"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(restored["episodes"][0]["title"],"Upcoming fourth");
        assert_eq!(call(Method::PUT,format!("{route}/expected"),json!({"revision":3,"episodes":[]})).await.unwrap().status(),204);
        let mut definition:Value=call(Method::GET,format!("/api/v1/television/orders/{order_id}"),Value::Null).await.unwrap().json().await.unwrap();
        definition["entries"].as_array_mut().unwrap().retain(|entry| !entry["episode_ids"].as_array().unwrap().contains(&missing["id"]));
        assert_eq!(call(Method::PUT,format!("/api/v1/television/orders/{order_id}"),definition).await.unwrap().status(),204);
        let combined = episodes[1]["versions"][0]["id"].as_str().unwrap();
        assert_eq!(call(Method::GET,format!("{route}/episodes?season=0&cursor={}",episodes[0]["id"].as_str().unwrap()),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::GET,"/api/v1/television/series?limit=0".into(),Value::Null).await.unwrap().status(),400);
        let absolute: Value = call(Method::GET,format!("{route}/episodes?order=absolute"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(absolute["items"].as_array().unwrap().len(),5);
        assert!(absolute["items"][4]["season"].is_null());
        assert_eq!(absolute["items"][4]["absolute_number"],5);
        let next: Value = call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(next["episode"]["number"],1);
        let alternate = episodes[0]["versions"].as_array().unwrap().iter().find(|v|v["title"]=="alternate").unwrap()["id"].as_str().unwrap();
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration) VALUES($1,$2,2,4)").bind(identity["profile_id"].as_str().unwrap().parse::<Uuid>().unwrap()).bind(alternate.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        let resume: Value = call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(resume["item_id"],alternate);
        let episode_id = episodes[0]["id"].as_str().unwrap();
        assert_eq!(call(Method::PUT,format!("/api/v1/television/episodes/{episode_id}/watched"),json!({"watched":true})).await.unwrap().status(),204);
        assert_eq!(call(Method::PUT,format!("/api/v1/television/episodes/{episode_id}/watched"),json!({"watched":false})).await.unwrap().status(),204);
        let cleared: Value = call(Method::GET,format!("{route}/episodes?season=1"),Value::Null).await.unwrap().json().await.unwrap();
        assert!(cleared["items"][0]["versions"].as_array().unwrap().iter().all(|v|v["watched"]==false));
        assert_eq!(call(Method::PUT,format!("/api/v1/items/{combined}/watched"),json!({"watched":true})).await.unwrap().status(),204);
        let next: Value = call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(next["episode"]["number"],3);
        tokio::fs::remove_file(season.join("third.mkv")).await.unwrap();
        jobs::scan_library(&state,library_id).await.unwrap();
        let next: Value = call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(next["episode"]["available"],false);
        assert!(next["item_id"].is_null());
        let reviews: Value = call(Method::GET,"/api/v1/television/reviews".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(reviews["items"].as_array().unwrap().len(),1);
        assert_eq!(reviews["items"][0]["reason"],"missing_numbering");
        let ambiguous = reviews["items"][0]["item"]["id"].as_str().unwrap();
        let assignment = json!({"series_id":series_id,"season":1,"episode_numbers":[6],"absolute_episode_numbers":[6]});
        assert_eq!(call(Method::PUT,format!("/api/v1/television/items/{ambiguous}/match"),assignment.clone()).await.unwrap().status(),204);
        assert_eq!(call(Method::PUT,format!("/api/v1/television/items/{ambiguous}/match"),json!({"series_id":series_id,"season":1,"episode_numbers":[6],"absolute_episode_numbers":[3]})).await.unwrap().status(),409);
        let history: Value = call(Method::GET,format!("/api/v1/items/{ambiguous}/metadata/history"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(call(Method::POST,format!("/api/v1/items/{ambiguous}/metadata/history/{}/restore",history[0]["id"]),Value::Null).await.unwrap().status(),204);
        let restored: Value = call(Method::GET,"/api/v1/television/reviews".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(restored["items"][0]["item"]["id"],ambiguous);
        assert_eq!(call(Method::PUT,format!("/api/v1/television/items/{ambiguous}/match"),assignment).await.unwrap().status(),204);
        assert_eq!(call(Method::PUT,format!("/api/v1/television/items/{ambiguous}/match"),json!({"series_title":"Wrong","season":1,"episode_numbers":[1,2],"absolute_episode_numbers":[6]})).await.unwrap().status(),400);
        let histories: i64 = sqlx::query_scalar("SELECT count(*) FROM metadata_history").fetch_one(&state.db).await.unwrap();
        let mut cached = state.clone();
        let mut cached_config = (*state.config).clone();
        cached_config.ffprobe = "foxytail-test-missing-ffprobe".into();
        cached.config = Arc::new(cached_config);
        jobs::scan_library(&cached,library_id).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM metadata_history").fetch_one(&state.db).await.unwrap(),histories);
        assert_eq!(jobs::fingerprint(&original).await.unwrap(),fingerprint);
        let mapped: Value = call(Method::GET,format!("{route}/episodes?season=1"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(mapped["items"].as_array().unwrap().last().unwrap()["number"],6);
        assert_eq!(call(Method::PUT,format!("/api/v1/television/items/{ambiguous}/match"),json!({"series_title":"Manual Series","season":1,"episode_numbers":[8],"absolute_episode_numbers":[8]})).await.unwrap().status(),204);
        jobs::scan_library(&cached,library_id).await.unwrap();
        let manual: Value = call(Method::GET,"/api/v1/television/series?query=Manual%20Series".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(manual["items"].as_array().unwrap().len(),1);
        assert_ne!(manual["items"][0]["id"],series_id);
        assert_eq!(manual["items"][0]["episode_count"],1);
        let bulk:Vec<_>=(1..=2000).map(|number|json!({"season":9,"number":number,"absolute_number":null,"title":format!("Batch {number}"),"air_date":null})).collect();
        assert_eq!(call(Method::PUT,format!("{route}/expected"),json!({"revision":4,"episodes":bulk})).await.unwrap().status(),204);
        let bulk_page:Value=call(Method::GET,format!("{route}/episodes?season=9&limit=200"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(bulk_page["items"].as_array().unwrap().len(),200);
        assert_eq!(bulk_page["items"][0]["number"],1);
        assert!(bulk_page["next_cursor"].is_string());
        assert_eq!(call(Method::PUT,format!("{route}/expected"),json!({"revision":5,"episodes":[]})).await.unwrap().status(),204);
        let anime_media = directory.path().join("anime");
        let anime_root = anime_media.join("Series").join("Anime");
        tokio::fs::create_dir_all(&anime_root).await.unwrap();
        tokio::fs::copy(&original,anime_root.join("episode.mkv")).await.unwrap();
        tokio::fs::write(anime_root.join("tvshow.nfo"),"<tvshow><title>Anime Fixture</title></tvshow>").await.unwrap();
        tokio::fs::write(anime_root.join("episode.nfo"),"<episodedetails><title>Absolute eighth</title><absolute_episode>8</absolute_episode></episodedetails>").await.unwrap();
        let anime: Value = call(Method::POST,"/api/v1/libraries".into(),json!({"name":"Anime","roots":[{"folder":anime_media}]})).await.unwrap().json().await.unwrap();
        jobs::scan_library(&state,anime["id"].as_str().unwrap().parse().unwrap()).await.unwrap();
        let local: Value = call(Method::GET,format!("/api/v1/television/series?library_id={}",anime["id"].as_str().unwrap()),Value::Null).await.unwrap().json().await.unwrap();
        let local_id = local["items"][0]["id"].clone();
        tokio::fs::write(anime_root.join("tvshow.nfo"),"<tvshow><title>Anime Fixture</title><uniqueid type='anilist' entity='anime'>123</uniqueid></tvshow>").await.unwrap();
        jobs::scan_library(&state,anime["id"].as_str().unwrap().parse().unwrap()).await.unwrap();
        let page: Value = call(Method::GET,"/api/v1/television/series?limit=1".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(page["items"][0]["kind"],"anime");
        assert_eq!(page["items"][0]["id"],local_id);
        let facets: Value = call(Method::GET,"/api/v1/television/series/facets".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(facets["categories"],json!(["standard","anime"]));
        let animated: Value = call(Method::GET,"/api/v1/television/series?category=anime&limit=1".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(animated["items"][0]["id"],local_id);
        let after: Value = call(Method::GET,format!("/api/v1/television/series?category=anime&cursor={}",local_id.as_str().unwrap()),Value::Null).await.unwrap().json().await.unwrap();
        assert!(after["items"].as_array().unwrap().is_empty());
        let standard: Value = call(Method::GET,"/api/v1/television/series?category=standard".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert!(!standard["items"].as_array().unwrap().is_empty());
        assert!(standard["items"].as_array().unwrap().iter().all(|series|series["kind"]=="series"));
        assert_eq!(call(Method::GET,"/api/v1/television/series?category=cartoon".into(),Value::Null).await.unwrap().status(),400);
        assert_eq!(page["items"][0]["external_ids"]["anilist:anime"]["id"],"123");
        assert_eq!(call(Method::GET,format!("/api/v1/television/series?library_id={library_id}&cursor={}",page["next_cursor"].as_str().unwrap()),Value::Null).await.unwrap().status(),404);
        let anime_next: Value = call(Method::GET,format!("/api/v1/television/series/{}/next?order=absolute",page["items"][0]["id"].as_str().unwrap()),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(anime_next["episode"]["absolute_number"],8);
        assert!(anime_next["episode"]["season"].is_null());
        assert_eq!(call(Method::PATCH,format!("/api/v1/items/{ambiguous}"),json!({"title":"Bad","metadata":{"season":-1},"locked_fields":[]})).await.unwrap().status(),400);
        auth::insert_account(&state,AccountInput { name: None, child: false, birth_year: None, rating_offset: 0,username:"viewer".into(),password:"Television viewer password".into(),admin:false,adult:false}).await.unwrap();
        let login = client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"viewer","password":"Television viewer password"})).send().await.unwrap();
        let viewer_cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let viewer: Value = login.json().await.unwrap();
        let view = |path:String| client.get(format!("{origin}{path}")).header("Cookie",&viewer_cookie).send();
        let denied: Value = view("/api/v1/television/series".into()).await.unwrap().json().await.unwrap();
        assert!(denied["items"].as_array().unwrap().is_empty());
        assert_eq!(view(route.clone()).await.unwrap().status(),404);
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library_id).bind(viewer["profile_id"].as_str().unwrap().parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        assert_eq!(view(route.clone()).await.unwrap().status(),200);
        assert_eq!(view(format!("{route}/expected")).await.unwrap().status(),403);
        assert_eq!(view(format!("/api/v1/television/orders/{order_id}/history")).await.unwrap().status(),403);
        assert_eq!(view(format!("/api/v1/television/orders/{order_id}")).await.unwrap().status(),200);
        let viewer_choice:Value=view(route.clone()).await.unwrap().json().await.unwrap();
        assert!(viewer_choice["selected_order"]["order_id"].is_null());
        assert_eq!(view("/api/v1/television/reviews".into()).await.unwrap().status(),403);
        assert_eq!(call(Method::PUT,format!("{route}/state"),json!({"favorite":true,"watched":true})).await.unwrap().status(),204);
        let marked: Value = call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(marked["series"]["favorite"],true);
        assert_eq!(marked["series"]["watched_count"],marked["series"]["episode_count"]);
        assert_eq!(call(Method::PUT,format!("{route}/state"),json!({"favorite":false,"watched":false})).await.unwrap().status(),204);
        let reset: Value = call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(reset["series"]["favorite"],false);
        assert_eq!(reset["series"]["watched_count"],0);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library_id).execute(&state.db).await.unwrap();
        for suffix in ["","/episodes","/next"] { assert_eq!(call(Method::GET,format!("{route}{suffix}"),Value::Null).await.unwrap().status(),404); }
        for suffix in ["/orders","/expected","/order-members","/expected/history"] {assert_eq!(call(Method::GET,format!("{route}{suffix}"),Value::Null).await.unwrap().status(),404);}
        assert_eq!(call(Method::GET,format!("/api/v1/television/orders/{order_id}"),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::GET,format!("/api/v1/television/series?cursor={series_id}"),Value::Null).await.unwrap().status(),404);
        assert_eq!(view(route.clone()).await.unwrap().status(),404);
        let hidden: Value = call(Method::GET,"/api/v1/television/reviews".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert!(hidden["items"].as_array().unwrap().is_empty());
        assert_eq!(call(Method::PUT,"/api/v1/protected/pin".into(),json!({"pin":"123456","password":"Television catalog password"})).await.unwrap().status(),204);
        assert_eq!(call(Method::POST,"/api/v1/protected/unlock".into(),json!({"pin":"123456"})).await.unwrap().status(),200);
        assert_eq!(call(Method::GET,route.clone(),Value::Null).await.unwrap().status(),200);
        sqlx::query("DELETE FROM library_grants WHERE library_id=$1 AND profile_id=$2").bind(library_id).bind(identity["profile_id"].as_str().unwrap().parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        assert_eq!(call(Method::GET,route,Value::Null).await.unwrap().status(),404);
    }).catch_unwind().await;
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
