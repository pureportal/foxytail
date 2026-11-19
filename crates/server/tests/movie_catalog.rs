use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

async fn call(origin: &str, token: &str, method: Method, path: &str, body: Value) -> Response {
    Client::new()
        .request(method, format!("{origin}{path}"))
        .bearer_auth(token)
        .json(&body)
        .send()
        .await
        .unwrap()
}
async fn value(origin: &str, token: &str, method: Method, path: &str, body: Value) -> Value {
    let response = call(origin, token, method, path, body).await;
    let status = response.status();
    let value: Value = response.json().await.unwrap();
    assert_eq!(status, 200, "{path}: {value}");
    value
}
async fn fixture(ffmpeg: &str, path: &Path, metadata: &Path, size: &str, duration: &str) {
    assert!(
        tokio::process::Command::new(ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                &format!("testsrc2=size={size}:rate=24:duration={duration}"),
                "-f",
                "ffmetadata",
                "-i"
            ])
            .arg(metadata)
            .args([
                "-map",
                "0:v:0",
                "-map_metadata",
                "1",
                "-map_chapters",
                "1",
                "-c:v",
                "libx264",
                "-preset",
                "ultrafast",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart"
            ])
            .arg(path)
            .status()
            .await
            .unwrap()
            .success()
    );
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn canonical_movies_editions_extras_chapters_playback_matching_and_scopes() {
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
    let mut sessions = Vec::new();
    for (name, admin) in [("movies", true), ("viewer", false)] {
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: name.into(),
                password: Uuid::new_v4().simple().to_string(),
                admin,
                adult: admin,
            },
        )
        .await
        .unwrap();
        let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&state.db)
            .await
            .unwrap();
        sessions.push(
            auth::new_session(&state, account, profile, "Movie test", false)
                .await
                .unwrap(),
        );
    }
    let server = tokio::spawn(
        axum::serve(
            listener,
            media_server::router(state.clone()).into_make_service(),
        )
        .into_future(),
    );
    let outcome=std::panic::AssertUnwindSafe(async {
        let token=&sessions[0].0;
        let library=root.path().join("movies");let folder=library.join("A movie");let trailers=folder.join("trailers");let orphan=library.join("Orphan").join("extras");
        tokio::fs::create_dir_all(&trailers).await.unwrap();tokio::fs::create_dir_all(&orphan).await.unwrap();
        tokio::fs::write(folder.join("movie.nfo"),"<movie><title>Canonical Movie</title><year>2025</year><uniqueid type='tmdb'>42</uniqueid></movie>").await.unwrap();
        let metadata=root.path().join("chapters.ffmetadata");tokio::fs::write(&metadata,";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=3000\ntitle=Opening\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=3000\nEND=6000\ntitle=Ending\n").await.unwrap();
        let first=folder.join("Low.mp4");let second=folder.join("High.mp4");let cut=folder.join("Movie {edition-Director's Cut}.mp4");
        fixture(&state.config.ffmpeg,&first,&metadata,"128x72","6").await;fixture(&state.config.ffmpeg,&second,&metadata,"256x144","6").await;fixture(&state.config.ffmpeg,&cut,&metadata,"256x144","8").await;
        tokio::fs::copy(&first,trailers.join("Preview.mp4")).await.unwrap();tokio::fs::copy(&first,orphan.join("Lost.mp4")).await.unwrap();
        let theme=folder.join("Theme.wav");assert!(tokio::process::Command::new(&state.config.ffmpeg).args(["-hide_banner","-loglevel","error","-f","lavfi","-i","sine=frequency=440:duration=1"]).arg(&theme).status().await.unwrap().success());
        let id=value(&origin,token,Method::POST,"/api/v1/libraries",json!({"name":"Movies","folders":[{"kind":"movie","path":library}]})).await["id"].as_str().unwrap().to_owned();
        let library_id:Uuid=id.parse().unwrap();jobs::scan_library(&state,library_id).await.unwrap();
        let movies=value(&origin,token,Method::GET,&format!("/api/v1/movies?library_id={id}&limit=1"),Value::Null).await;assert_eq!(movies["items"].as_array().unwrap().len(),1);
        let movie=&movies["items"][0];assert_eq!(movie["title"],"Canonical Movie");assert_eq!(movie["edition_count"],2);assert_eq!(movie["version_count"],3);assert_eq!(movie["available_count"],3);
        let movie_id=movie["id"].as_str().unwrap();assert_ne!(movie_id,"42");let route=format!("/api/v1/movies/{movie_id}");
        assert_eq!(value(&origin,token,Method::GET,&format!("/api/v1/movies/facets?library_id={id}"),Value::Null).await["resolutions"],json!([360]));
        assert_eq!(value(&origin,token,Method::GET,&format!("/api/v1/movies/facets?library_id={id}"),Value::Null).await["categories"],json!(["standard"]));
        assert!(value(&origin,token,Method::GET,&format!("/api/v1/movies?library_id={id}&category=anime"),Value::Null).await["items"].as_array().unwrap().is_empty());
        assert_eq!(value(&origin,token,Method::GET,&format!("/api/v1/movies?library_id={id}&category=standard&limit=1"),Value::Null).await["items"][0]["id"],movie["id"]);
        assert!(value(&origin,token,Method::GET,&format!("/api/v1/movies?library_id={id}&category=standard&cursor={movie_id}"),Value::Null).await["items"].as_array().unwrap().is_empty());
        assert_eq!(value(&origin,token,Method::GET,&format!("/api/v1/movies?library_id={id}&resolution=360"),Value::Null).await["items"].as_array().unwrap().len(),1);
        assert!(value(&origin,token,Method::GET,&format!("/api/v1/movies?library_id={id}&resolution=2160"),Value::Null).await["items"].as_array().unwrap().is_empty());
        let invalid_resolution=call(&origin,token,Method::GET,&format!("/api/v1/movies?library_id={id}&resolution=1000"),Value::Null).await;assert_eq!(invalid_resolution.status(),400);assert_eq!(invalid_resolution.json::<Value>().await.unwrap()["error"],"invalid_resolution");
        let target=json!({"type":"movie","id":movie_id});
        let collection=value(&origin,token,Method::POST,"/api/v1/collections",json!({"library_id":library_id,"name":"Movie works"})).await;
        let entries=format!("/api/v1/collections/{}/entries",collection["id"].as_str().unwrap());
        assert_eq!(call(&origin,token,Method::POST,&entries,json!({"revision":1,"action":{"type":"add","target":target}})).await.status(),200);
        let saved=value(&origin,token,Method::GET,&entries,Value::Null).await;assert_eq!(saved["items"][0]["choice"]["target"],target);assert_eq!(saved["items"][0]["choice"]["title"],"Canonical Movie");
        assert_eq!(call(&origin,token,Method::PUT,"/api/v1/watchlist",json!({"target":target,"saved":true})).await.status(),204);
        assert_eq!(value(&origin,token,Method::GET,"/api/v1/watchlist",Value::Null).await["items"][0]["choice"]["target"],target);
        let detail=value(&origin,token,Method::GET,&route,Value::Null).await;assert_eq!(detail["extra_count"],1);
        let default=detail["editions"].as_array().unwrap().iter().find(|edition|edition["name"].is_null()).unwrap()["id"].as_str().unwrap();
        let directors=detail["editions"].as_array().unwrap().iter().find(|edition|edition["name"]=="Director's Cut").unwrap()["id"].as_str().unwrap();
        assert_eq!(detail["selected_edition_id"],default);
        assert_eq!(detail["editions"].as_array().unwrap().iter().find(|edition|edition["id"]==default).unwrap()["resolutions"],json!([360]));
        let files=value(&origin,token,Method::GET,&format!("{route}/versions?edition_id={default}&limit=1"),Value::Null).await;
        assert!(files["next_cursor"].is_string());let more=value(&origin,token,Method::GET,&format!("{route}/versions?edition_id={default}&cursor={}",files["next_cursor"].as_str().unwrap()),Value::Null).await;assert_eq!(more["items"].as_array().unwrap().len(),1);
        let all=value(&origin,token,Method::GET,&format!("{route}/versions?edition_id={default}"),Value::Null).await;let high=all["items"].as_array().unwrap().iter().find(|file|file["height"]==144).unwrap();let low=all["items"].as_array().unwrap().iter().find(|file|file["height"]==72).unwrap();
        assert_eq!(high["chapters"][1]["start"],3.);assert_eq!(high["chapters"][1]["title"],"Ending");assert!(high["chapter_error"].is_null());
        let extras=value(&origin,token,Method::GET,&format!("{route}/versions?extras=true"),Value::Null).await;assert_eq!(extras["items"][0]["extra_type"],"trailer");assert!(extras["items"][0]["edition_id"].is_null());
        let caps=json!({"containers":["mp4"],"video_codecs":["h264"],"audio_codecs":[]});
        let selected=value(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps})).await;assert_eq!(selected["version"]["file_id"],high["file_id"]);assert_eq!(selected["plan"]["mode"],"direct");
        assert_eq!(high["resolution"],360);
        assert_eq!(value(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps,"resolution":360})).await["version"]["resolution"],360);
        assert_eq!(call(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps,"resolution":2160})).await.status(),404);
        assert_eq!(call(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps,"resolution":360,"file_id":high["file_id"]})).await.status(),400);
        let session=value(&origin,token,Method::POST,"/api/v1/playback/sessions",json!({"item_id":high["item"]["id"],"file_id":high["file_id"],"capabilities":caps})).await;
        let progress=value(&origin,token,Method::POST,&format!("/api/v1/playback/sessions/{}/progress",session["session_id"].as_str().unwrap()),json!({"position":1.25,"duration":6.,"sequence":1,"revision":0})).await;assert_eq!(progress["revision"],1);
        let resumed=value(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps,"file_id":low["file_id"]})).await;assert_eq!(resumed["position"],1.25);
        let chapter=value(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps,"file_id":low["file_id"],"start_at":3.})).await;assert_eq!(chapter["position"],3.);
        assert_eq!(call(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps,"file_id":low["file_id"],"start_at":8.})).await.status(),400);
        assert_eq!(call(&origin,token,Method::DELETE,&format!("/api/v1/playback/sessions/{}",session["session_id"].as_str().unwrap()),Value::Null).await.status(),204);
        let prior=value(&origin,token,Method::POST,"/api/v1/playback/sessions",json!({"item_id":low["item"]["id"],"file_id":low["file_id"],"capabilities":caps})).await;
        value(&origin,token,Method::POST,&format!("/api/v1/playback/sessions/{}/progress",prior["session_id"].as_str().unwrap()),json!({"position":1.5,"duration":6.,"sequence":1,"revision":0})).await;
        fixture(&state.config.ffmpeg,&first,&metadata,"128x72","12").await;
        jobs::scan_library(&state,library_id).await.unwrap();
        let old_bytes=Client::new().get(prior["media_url"].as_str().unwrap()).send().await.unwrap();assert_eq!(old_bytes.status(),404);
        assert_eq!(call(&origin,token,Method::POST,&format!("/api/v1/playback/sessions/{}/progress",prior["session_id"].as_str().unwrap()),json!({"position":3.,"duration":6.,"sequence":1,"revision":0})).await.status(),404);
        let stale=call(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps,"file_id":low["file_id"],"expected_fingerprint":low["fingerprint"],"start_at":3.})).await;
        assert_eq!(stale.status(),409);assert_eq!(stale.json::<Value>().await.unwrap()["error"],"source_changed");
        let stale_session=call(&origin,token,Method::POST,"/api/v1/playback/sessions",json!({"item_id":low["item"]["id"],"file_id":low["file_id"],"expected_fingerprint":low["fingerprint"],"capabilities":caps})).await;
        assert_eq!(stale_session.status(),409);
        let mismatch=call(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps,"file_id":low["file_id"]})).await;assert_eq!(mismatch.status(),409);assert_eq!(mismatch.json::<Value>().await.unwrap()["error"],"movie_timeline_mismatch");
        assert_eq!(value(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps,"file_id":low["file_id"],"resume":false})).await["position"],0.);
        assert_eq!(call(&origin,token,Method::PUT,&format!("{route}/edition"),json!({"edition_id":directors})).await.status(),204);
        let cut_selected=value(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps})).await;assert_eq!(cut_selected["version"]["edition_id"],directors);assert_eq!(cut_selected["position"],0.);
        assert_eq!(call(&origin,&sessions[1].0,Method::GET,&route,Value::Null).await.status(),404);
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library_id).bind(sessions[1].1.profile_id).execute(&state.db).await.unwrap();
        let viewer=value(&origin,&sessions[1].0,Method::GET,&route,Value::Null).await;assert_eq!(viewer["selected_edition_id"],default);
        assert_eq!(call(&origin,&sessions[1].0,Method::GET,"/api/v1/movies/reviews",Value::Null).await.status(),403);
        let reviews=value(&origin,token,Method::GET,"/api/v1/movies/reviews",Value::Null).await;
        assert!(reviews["items"].as_array().unwrap().iter().any(|row|row["reason"]=="invalid_metadata"));
        let orphan_row=reviews["items"].as_array().unwrap().iter().find(|row|row["reason"]=="missing_movie").unwrap();
        let orphan_id=orphan_row["item"]["id"].as_str().unwrap();assert_eq!(call(&origin,token,Method::PUT,&format!("/api/v1/movies/items/{orphan_id}/match"),json!({"movie_id":movie_id,"extra_type":"featurette","edition":null})).await.status(),204);
        assert_eq!(value(&origin,token,Method::GET,&route,Value::Null).await["extra_count"],2);
        jobs::scan_library(&state,library_id).await.unwrap();assert_eq!(value(&origin,token,Method::GET,&route,Value::Null).await["extra_count"],2);
        assert_eq!(call(&origin,token,Method::PUT,&format!("{route}/state"),json!({"favorite":true,"watched":true})).await.status(),204);
        let marked=value(&origin,token,Method::GET,&route,Value::Null).await;assert_eq!(marked["movie"]["favorite"],true);assert_eq!(marked["movie"]["watched"],true);
        assert_eq!(call(&origin,token,Method::PUT,&format!("{route}/state"),json!({"favorite":false,"watched":false})).await.status(),204);
        let reset=value(&origin,token,Method::GET,&route,Value::Null).await;assert_eq!(reset["movie"]["favorite"],false);assert_eq!(reset["movie"]["watched"],false);
        assert!(reset["editions"].as_array().unwrap().iter().all(|edition|edition["resume"].is_null()||edition["resume"]["position"].as_f64()==Some(0.)));
        assert_eq!(call(&origin,token,Method::PUT,&format!("{route}/state"),json!({})).await.status(),400);
        let main_profile=sessions[0].1.profile_id;let party_profile=sessions[1].1.profile_id;
        sqlx::query("INSERT INTO session_party(session_id,account_id) VALUES($1,$2)").bind(sessions[0].1.session_id).bind(sessions[1].1.account_id).execute(&state.db).await.unwrap();
        let watched=|profile:Uuid|{let db=state.db.clone();let item:Uuid=high["item"]["id"].as_str().unwrap().parse().unwrap();async move{sqlx::query_scalar::<_,bool>("SELECT watched FROM progress WHERE profile_id=$1 AND item_id=$2").bind(profile).bind(item).fetch_optional(&db).await.unwrap().unwrap_or(false)}};
        let together=value(&origin,token,Method::POST,"/api/v1/playback/sessions",json!({"item_id":high["item"]["id"],"file_id":high["file_id"],"capabilities":caps})).await;
        let together_progress=format!("/api/v1/playback/sessions/{}/progress",together["session_id"].as_str().unwrap());
        let revision:i64=sqlx::query_scalar("SELECT coalesce((SELECT revision FROM progress WHERE profile_id=$1 AND item_id=$2),0)").bind(main_profile).bind(high["item"]["id"].as_str().unwrap().parse::<Uuid>().unwrap()).fetch_one(&state.db).await.unwrap();
        let halfway=value(&origin,token,Method::POST,&together_progress,json!({"position":3.,"duration":6.,"sequence":1,"revision":revision})).await;
        assert!(!watched(main_profile).await);assert!(!watched(party_profile).await);
        value(&origin,token,Method::POST,&together_progress,json!({"position":5.7,"duration":6.,"sequence":2,"revision":halfway["revision"]})).await;
        assert!(watched(main_profile).await);assert!(watched(party_profile).await);
        sqlx::query("DELETE FROM session_party WHERE session_id=$1").bind(sessions[0].1.session_id).execute(&state.db).await.unwrap();
        assert_eq!(call(&origin,token,Method::DELETE,&format!("/api/v1/playback/sessions/{}",together["session_id"].as_str().unwrap()),Value::Null).await.status(),204);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library_id).execute(&state.db).await.unwrap();
        assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),404);assert_eq!(call(&origin,token,Method::POST,&format!("{route}/playback"),json!({"capabilities":caps})).await.status(),404);
        assert_eq!(call(&origin,token,Method::GET,&entries,Value::Null).await.status(),404);
        assert!(value(&origin,token,Method::GET,"/api/v1/watchlist",Value::Null).await["items"].as_array().unwrap().is_empty());
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '15 minutes' WHERE id=$1").bind(sessions[0].1.session_id).execute(&state.db).await.unwrap();assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),200);
        let hidden=value(&origin,&sessions[1].0,Method::GET,"/api/v1/movies",Value::Null).await;assert!(hidden["items"].as_array().unwrap().is_empty());
        sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1").bind(sessions[0].1.session_id).execute(&state.db).await.unwrap();assert_eq!(call(&origin,token,Method::GET,&route,Value::Null).await.status(),401);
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
