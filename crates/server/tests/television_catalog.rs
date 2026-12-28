#[path = "support/browser.rs"]
mod browser;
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
            name: "admin".into(),
            child: false,
            birth_year: None,
            rating_offset: 0,
            admin: true,
            adult: true,
        },
    )
    .await
    .unwrap();
    let server_state = state.clone();
    let server = tokio::spawn(async move {
        axum::serve(listener, media_server::router(server_state).unwrap())
            .await
            .unwrap();
    });
    let outcome = std::panic::AssertUnwindSafe(async {
        let client = Client::new();
        let login = browser::login(&state, "admin").await;
        assert_eq!(login.status(),200);
        let cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity: Value = login.json().await.unwrap();
        let call = |method,path:String,body:Value| client.request(method,format!("{origin}{path}")).header("Cookie",&cookie).header("X-CSRF-Token",identity["csrf"].as_str().unwrap()).header("Origin", origin.to_string()).json(&body).send();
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
        assert_eq!(response.status(),201);
        let library: Value = response.json().await.unwrap();
        let library_id: Uuid = library["id"].as_str().unwrap().parse().unwrap();
        jobs::scan_library(&state,library_id).await.unwrap();
        let response = call(Method::GET,"/api/v1/series".into(),Value::Null).await.unwrap();
        assert_eq!(response.status(),200);
        let list: Value = response.json().await.unwrap();
        assert_eq!(list["items"].as_array().unwrap().len(),1);
        let series = list["items"][0].clone();
        assert_eq!(series["episodeCount"],5);
        assert_eq!(series["availableCount"],5);
        let series_id = series["id"].as_str().unwrap();
        assert_ne!(series_id,"42");
        let route = format!("/api/v1/series/{series_id}");
        let detail: Value = call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(detail["seasons"][0]["number"],0);
        assert_eq!(detail["seasons"][1]["episodeCount"],3);
        let mut episodes = Vec::new();
        let mut cursor = String::new();
        loop {
            let response = call(Method::GET,format!("{route}/episodes?season=1&limit=1{cursor}"),Value::Null).await.unwrap();
            assert_eq!(response.status(),200);
            let page: Value = response.json().await.unwrap();
            episodes.extend(page["items"].as_array().unwrap().iter().cloned());
            if let Some(next) = page["nextCursor"].as_str() { cursor = format!("&cursor={next}"); } else { break; }
        }
        assert_eq!(episodes.len(),3);
        assert_eq!(episodes[0]["number"],1);
        assert_eq!(episodes[0]["versions"].as_array().unwrap().len(),2);
        assert_eq!(episodes[1]["number"],2);
        let expected_body=json!({"revision":0,"episodes":[{"season":1,"number":4,"absoluteNumber":99,"title":"Upcoming fourth","airDate":"2100-01-01"}]});
        assert_eq!(call(Method::PUT,format!("{route}/expected"),expected_body.clone()).await.unwrap().status(),200);
        assert_eq!(call(Method::PUT,format!("{route}/expected"),expected_body).await.unwrap().status(),409);
        let coverage:Value=call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(coverage["series"]["episodeCount"],6);
        assert_eq!(coverage["series"]["availableCount"],5);
        let expected_page:Value=call(Method::GET,format!("{route}/episodes?season=1"),Value::Null).await.unwrap().json().await.unwrap();
        let missing=expected_page["items"].as_array().unwrap().last().unwrap();
        assert_eq!(missing["number"],4);
        assert_eq!(missing["title"],"Upcoming fourth");
        assert_eq!(missing["releasePending"],true);
        assert!(missing["versions"].as_array().unwrap().is_empty());
        assert_eq!(call(Method::PUT,format!("/api/v1/episodes/{}/watched",missing["id"].as_str().unwrap()),json!({"watched":true})).await.unwrap().status(),409);
        let entry=|number:i32,members:Value,special:bool|json!({"id":null,"season":2,"number":number,"title":format!("Display {number}"),"special":special,"episodeIds":members});
        let ordered=json!({"name":"Story order","revision":0,"entries":[entry(1,json!([episodes[2]["id"]]),false),entry(2,json!([episodes[0]["id"],episodes[1]["id"]]),false),entry(3,json!([episodes[0]["id"]]),false),entry(4,json!([missing["id"]]),false)]});
        let created=call(Method::POST,format!("{route}/orders"),ordered).await.unwrap();
        assert_eq!(created.status(),201);
        let order:Value=created.json().await.unwrap();
        let order_id=order["id"].as_str().unwrap();
        let custom_path=format!("{route}/episodes?orderId={order_id}&orderRevision=1");
        let mut custom_rows=Vec::new();
        let mut cursor=String::new();
        loop {
            let response=call(Method::GET,format!("{custom_path}&limit=1{cursor}"),Value::Null).await.unwrap();
            assert_eq!(response.status(),200);
            let page:Value=response.json().await.unwrap();
            custom_rows.extend(page["items"].as_array().unwrap().iter().cloned());
            if let Some(next)=page["nextCursor"].as_str(){cursor=format!("&cursor={next}");}else{break;}
        }
        assert_eq!(custom_rows.len(),5);
        assert_eq!(custom_rows[0]["id"],episodes[2]["id"]);
        assert_eq!(custom_rows[1]["displayNumber"],2);
        assert_eq!(custom_rows[2]["displayNumber"],2);
        assert_eq!(custom_rows[1]["id"],custom_rows[3]["id"]);
        assert_ne!(custom_rows[1]["occurrenceId"],custom_rows[3]["occurrenceId"]);
        assert_eq!(call(Method::GET,format!("{route}/episodes?order=aired&orderId={order_id}"),Value::Null).await.unwrap().status(),422);
        assert_eq!(call(Method::GET,format!("{route}/episodes?orderId={order_id}&cursor={}",custom_rows[0]["occurrenceId"].as_str().unwrap()),Value::Null).await.unwrap().status(),422);
        assert_eq!(call(Method::PUT,format!("{route}/order"),json!({"basis":null,"orderId":order_id})).await.unwrap().status(),200);
        let selected:Value=call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(selected["selectedOrder"]["orderId"],order_id);
        assert_eq!(selected["seasons"][0]["number"],2);
        let reordered:Value=call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(reordered["episode"]["id"],episodes[2]["id"]);
        assert_eq!(call(Method::DELETE,format!("/api/v1/episode-orders/{order_id}"),Value::Null).await.unwrap().status(),409);
        let mut definition:Value=call(Method::GET,format!("/api/v1/episode-orders/{order_id}"),Value::Null).await.unwrap().json().await.unwrap();
        definition["entries"].as_array_mut().unwrap().swap(0,1);
        assert_eq!(call(Method::PATCH,format!("/api/v1/episode-orders/{order_id}"),definition.clone()).await.unwrap().status(),200);
        assert_eq!(call(Method::PATCH,format!("/api/v1/episode-orders/{order_id}"),definition).await.unwrap().status(),409);
        let history:Value=call(Method::GET,format!("/api/v1/episode-orders/{order_id}/history"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(history["items"].as_array().unwrap().len(),1);
        assert_eq!(call(Method::POST,format!("/api/v1/episode-orders/{order_id}/restore"),json!({"historyId":history["items"][0]["id"],"revision":2})).await.unwrap().status(),200);
        let restored:Value=call(Method::GET,format!("{route}/episodes?orderId={order_id}&orderRevision=3"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(restored["items"][0]["id"],episodes[2]["id"]);
        assert_eq!(call(Method::GET,custom_path,Value::Null).await.unwrap().status(),409);
        assert_eq!(call(Method::PUT,format!("{route}/order"),json!({"basis":"aired","orderId":null})).await.unwrap().status(),200);
        assert_eq!(call(Method::PUT,format!("{route}/expected"),json!({"revision":1,"episodes":[]})).await.unwrap().status(),200);
        let history:Value=call(Method::GET,format!("{route}/expected-history"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(call(Method::POST,format!("{route}/restore-expected"),json!({"historyId":history["items"][0]["id"],"revision":2})).await.unwrap().status(),200);
        let restored:Value=call(Method::GET,format!("{route}/expected"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(restored["episodes"][0]["title"],"Upcoming fourth");
        assert_eq!(call(Method::PUT,format!("{route}/expected"),json!({"revision":3,"episodes":[]})).await.unwrap().status(),200);
        let mut definition:Value=call(Method::GET,format!("/api/v1/episode-orders/{order_id}"),Value::Null).await.unwrap().json().await.unwrap();
        definition["entries"].as_array_mut().unwrap().retain(|entry| !entry["episodeIds"].as_array().unwrap().contains(&missing["id"]));
        assert_eq!(call(Method::PATCH,format!("/api/v1/episode-orders/{order_id}"),definition).await.unwrap().status(),200);
        let combined = episodes[1]["versions"][0]["id"].as_str().unwrap();
        assert_eq!(call(Method::GET,format!("{route}/episodes?season=0&cursor={}",episodes[0]["id"].as_str().unwrap()),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::GET,"/api/v1/series?limit=0".into(),Value::Null).await.unwrap().status(),422);
        let absolute: Value = call(Method::GET,format!("{route}/episodes?order=absolute"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(absolute["items"].as_array().unwrap().len(),5);
        assert!(absolute["items"][4]["season"].is_null());
        assert_eq!(absolute["items"][4]["absoluteNumber"],5);
        let next: Value = call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(next["episode"]["number"],1);
        let alternate = episodes[0]["versions"].as_array().unwrap().iter().find(|v|v["title"]=="alternate").unwrap()["id"].as_str().unwrap();
        sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration) VALUES($1,$2,2,4)").bind(identity["profileId"].as_str().unwrap().parse::<Uuid>().unwrap()).bind(alternate.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
        let resume: Value = call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(resume["itemId"],alternate);
        let episode_id = episodes[0]["id"].as_str().unwrap();
        assert_eq!(call(Method::PUT,format!("/api/v1/episodes/{episode_id}/watched"),json!({"watched":true})).await.unwrap().status(),200);
        assert_eq!(call(Method::PUT,format!("/api/v1/episodes/{episode_id}/watched"),json!({"watched":false})).await.unwrap().status(),200);
        let cleared: Value = call(Method::GET,format!("{route}/episodes?season=1"),Value::Null).await.unwrap().json().await.unwrap();
        assert!(cleared["items"][0]["versions"].as_array().unwrap().iter().all(|v|v["watched"]==false));
        assert_eq!(call(Method::PUT,format!("/api/v1/items/{combined}/watched"),json!({"watched":true})).await.unwrap().status(),200);
        let next: Value = call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(next["episode"]["number"],3);
        tokio::fs::remove_file(season.join("third.mkv")).await.unwrap();
        jobs::scan_library(&state,library_id).await.unwrap();
        let next: Value = call(Method::GET,format!("{route}/next"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(next["episode"]["available"],false);
        assert!(next["itemId"].is_null());
        let reviews: Value = call(Method::GET,"/api/v1/series/reviews".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(reviews["items"].as_array().unwrap().len(),1);
        assert_eq!(reviews["items"][0]["reason"],"missing_numbering");
        let ambiguous = reviews["items"][0]["item"]["id"].as_str().unwrap();
        let assignment = json!({"seriesId":series_id,"season":1,"episodeNumbers":[6],"absoluteEpisodeNumbers":[6]});
        assert_eq!(call(Method::POST,format!("/api/v1/items/{ambiguous}/match-series"),assignment.clone()).await.unwrap().status(),200);
        assert_eq!(call(Method::POST,format!("/api/v1/items/{ambiguous}/match-series"),json!({"seriesId":series_id,"season":1,"episodeNumbers":[6],"absoluteEpisodeNumbers":[3]})).await.unwrap().status(),409);
        let history: Value = call(Method::GET,format!("/api/v1/items/{ambiguous}/metadata-history"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(call(Method::POST,format!("/api/v1/items/{ambiguous}/restore-metadata"),json!({"historyId":history["items"][0]["id"]})).await.unwrap().status(),200);
        let restored: Value = call(Method::GET,"/api/v1/series/reviews".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(restored["items"][0]["item"]["id"],ambiguous);
        assert_eq!(call(Method::POST,format!("/api/v1/items/{ambiguous}/match-series"),assignment).await.unwrap().status(),200);
        assert_eq!(call(Method::POST,format!("/api/v1/items/{ambiguous}/match-series"),json!({"seriesTitle":"Wrong","season":1,"episodeNumbers":[1,2],"absoluteEpisodeNumbers":[6]})).await.unwrap().status(),422);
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
        assert_eq!(call(Method::POST,format!("/api/v1/items/{ambiguous}/match-series"),json!({"seriesTitle":"Manual Series","season":1,"episodeNumbers":[8],"absoluteEpisodeNumbers":[8]})).await.unwrap().status(),200);
        jobs::scan_library(&cached,library_id).await.unwrap();
        let manual: Value = call(Method::GET,"/api/v1/series?query=Manual%20Series".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(manual["items"].as_array().unwrap().len(),1);
        assert_ne!(manual["items"][0]["id"],series_id);
        assert_eq!(manual["items"][0]["episodeCount"],1);
        let bulk:Vec<_>=(1..=2000).map(|number|json!({"season":9,"number":number,"absoluteNumber":null,"title":format!("Batch {number}"),"airDate":null})).collect();
        assert_eq!(call(Method::PUT,format!("{route}/expected"),json!({"revision":4,"episodes":bulk})).await.unwrap().status(),200);
        let bulk_page:Value=call(Method::GET,format!("{route}/episodes?season=9&limit=200"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(bulk_page["items"].as_array().unwrap().len(),200);
        assert_eq!(bulk_page["items"][0]["number"],1);
        assert!(bulk_page["nextCursor"].is_string());
        assert_eq!(call(Method::PUT,format!("{route}/expected"),json!({"revision":5,"episodes":[]})).await.unwrap().status(),200);
        let anime_media = directory.path().join("anime");
        let anime_root = anime_media.join("Series").join("Anime");
        tokio::fs::create_dir_all(&anime_root).await.unwrap();
        tokio::fs::copy(&original,anime_root.join("episode.mkv")).await.unwrap();
        tokio::fs::write(anime_root.join("tvshow.nfo"),"<tvshow><title>Anime Fixture</title></tvshow>").await.unwrap();
        tokio::fs::write(anime_root.join("episode.nfo"),"<episodedetails><title>Absolute eighth</title><absolute_episode>8</absolute_episode></episodedetails>").await.unwrap();
        let anime: Value = call(Method::POST,"/api/v1/libraries".into(),json!({"name":"Anime","roots":[{"folder":anime_media}]})).await.unwrap().json().await.unwrap();
        jobs::scan_library(&state,anime["id"].as_str().unwrap().parse().unwrap()).await.unwrap();
        let local: Value = call(Method::GET,format!("/api/v1/series?libraryId={}",anime["id"].as_str().unwrap()),Value::Null).await.unwrap().json().await.unwrap();
        let local_id = local["items"][0]["id"].clone();
        tokio::fs::write(anime_root.join("tvshow.nfo"),"<tvshow><title>Anime Fixture</title><uniqueid type='anilist' entity='anime'>123</uniqueid></tvshow>").await.unwrap();
        jobs::scan_library(&state,anime["id"].as_str().unwrap().parse().unwrap()).await.unwrap();
        let page: Value = call(Method::GET,"/api/v1/series?limit=1".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(page["items"][0]["kind"],"anime");
        assert_eq!(page["items"][0]["id"],local_id);
        let facets: Value = call(Method::GET,"/api/v1/series/facets".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(facets["categories"],json!(["standard","anime"]));
        let animated: Value = call(Method::GET,"/api/v1/series?category=anime&limit=1".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(animated["items"][0]["id"],local_id);
        let after: Value = call(Method::GET,format!("/api/v1/series?category=anime&cursor={}",local_id.as_str().unwrap()),Value::Null).await.unwrap().json().await.unwrap();
        assert!(after["items"].as_array().unwrap().is_empty());
        let standard: Value = call(Method::GET,"/api/v1/series?category=standard".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert!(!standard["items"].as_array().unwrap().is_empty());
        assert!(standard["items"].as_array().unwrap().iter().all(|series|series["kind"]=="series"));
        assert_eq!(call(Method::GET,"/api/v1/series?category=cartoon".into(),Value::Null).await.unwrap().status(),422);
        assert_eq!(page["items"][0]["externalIds"]["anilist:anime"]["id"],"123");
        assert_eq!(call(Method::GET,format!("/api/v1/series?libraryId={library_id}&cursor={}",page["nextCursor"].as_str().unwrap()),Value::Null).await.unwrap().status(),404);
        let anime_next: Value = call(Method::GET,format!("/api/v1/series/{}/next?order=absolute",page["items"][0]["id"].as_str().unwrap()),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(anime_next["episode"]["absoluteNumber"],8);
        assert!(anime_next["episode"]["season"].is_null());
        assert_eq!(call(Method::PATCH,format!("/api/v1/items/{ambiguous}"),json!({"title":"Bad","metadata":{"season":-1},"lockedFields":[]})).await.unwrap().status(),422);
        auth::insert_account(&state,AccountInput { name: "viewer".into(), child: false, birth_year: None, rating_offset: 0, admin: false, adult: false }).await.unwrap();
        let login = browser::login(&state, "viewer").await;
        let viewer_cookie = login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let view = |path:String| client.get(format!("{origin}{path}")).header("Cookie",&viewer_cookie).send();
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library_id).execute(&state.db).await.unwrap();
        let denied: Value = view("/api/v1/series".into()).await.unwrap().json().await.unwrap();
        assert!(denied["items"].as_array().unwrap().iter().all(|entry|entry["id"]!=series_id));
        assert_eq!(view(route.clone()).await.unwrap().status(),404);
        sqlx::query("UPDATE libraries SET protected=false WHERE id=$1").bind(library_id).execute(&state.db).await.unwrap();
        assert_eq!(view(route.clone()).await.unwrap().status(),200);
        assert_eq!(view(format!("{route}/expected")).await.unwrap().status(),403);
        assert_eq!(view(format!("/api/v1/episode-orders/{order_id}/history")).await.unwrap().status(),403);
        assert_eq!(view(format!("/api/v1/episode-orders/{order_id}")).await.unwrap().status(),200);
        let viewer_choice:Value=view(route.clone()).await.unwrap().json().await.unwrap();
        assert!(viewer_choice["selectedOrder"]["orderId"].is_null());
        assert_eq!(view("/api/v1/series/reviews".into()).await.unwrap().status(),403);
        assert_eq!(call(Method::PUT,format!("{route}/state"),json!({"favorite":true,"watched":true})).await.unwrap().status(),200);
        let marked: Value = call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(marked["series"]["favorite"],true);
        assert_eq!(marked["series"]["watchedCount"],marked["series"]["episodeCount"]);
        assert_eq!(call(Method::PUT,format!("{route}/state"),json!({"favorite":false,"watched":false})).await.unwrap().status(),200);
        let reset: Value = call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(reset["series"]["favorite"],false);
        assert_eq!(reset["series"]["watchedCount"],0);
        assert_eq!(call(Method::PUT,format!("{route}/order"),json!({"basis":"aired","orderId":null})).await.unwrap().status(),200);
        for (watched,query,number) in [(true,"order=aired".to_owned(),1),(false,"order=aired".to_owned(),1),(true,format!("orderId={order_id}"),2),(false,format!("orderId={order_id}"),2)] {
            assert_eq!(call(Method::PUT,format!("{route}/season-state?{query}"),json!({"season":number,"watched":watched})).await.unwrap().status(),200);
            let season: Value = call(Method::GET,format!("{route}/episodes?{query}&season={number}"),Value::Null).await.unwrap().json().await.unwrap();
            let playable = season["items"].as_array().unwrap().iter().filter(|episode|!episode["versions"].as_array().unwrap().is_empty()).collect::<Vec<_>>();
            assert!(!playable.is_empty());
            assert!(playable.iter().all(|episode|episode["watched"]==watched));
            let specials: Value = call(Method::GET,format!("{route}/episodes?order=aired&season=0"),Value::Null).await.unwrap().json().await.unwrap();
            assert!(specials["items"].as_array().unwrap().iter().all(|episode|episode["watched"]==false));
            let detail: Value = call(Method::GET,route.clone(),Value::Null).await.unwrap().json().await.unwrap();
            let seasons = detail["seasons"].as_array().unwrap();
            assert_eq!(seasons.iter().find(|season|season["number"]==0).unwrap()["watched"],false);
            assert_eq!(seasons.iter().find(|season|season["number"]==1).unwrap()["watched"],watched);
        }
        assert_eq!(call(Method::PUT,format!("{route}/season-state?order=aired"),json!({"season":99,"watched":true})).await.unwrap().status(),404);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library_id).execute(&state.db).await.unwrap();
        for suffix in ["","/episodes","/next"] { assert_eq!(call(Method::GET,format!("{route}{suffix}"),Value::Null).await.unwrap().status(),404); }
        for suffix in ["/orders","/expected","/order-members","/expected-history"] {assert_eq!(call(Method::GET,format!("{route}{suffix}"),Value::Null).await.unwrap().status(),404);}
        assert_eq!(call(Method::GET,format!("/api/v1/episode-orders/{order_id}"),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::GET,format!("/api/v1/series?cursor={series_id}"),Value::Null).await.unwrap().status(),404);
        assert_eq!(view(route.clone()).await.unwrap().status(),404);
        let hidden: Value = call(Method::GET,"/api/v1/series/reviews".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert!(hidden["items"].as_array().unwrap().is_empty());
        sqlx::query("UPDATE sessions SET settings_until=now()+interval '10 minutes'").execute(&state.db).await.unwrap();
        assert_eq!(call(Method::PUT,"/api/v1/settings/protected-pin".into(),json!({"pin":"123456"})).await.unwrap().status(),200);
        assert_eq!(call(Method::POST,"/api/v1/protected-libraries/unlock".into(),json!({"pin":"123456"})).await.unwrap().status(),200);
        assert_eq!(call(Method::GET,route.clone(),Value::Null).await.unwrap().status(),200);
        assert_eq!(call(Method::POST,"/api/v1/protected-libraries/lock".into(),Value::Null).await.unwrap().status(),200);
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
