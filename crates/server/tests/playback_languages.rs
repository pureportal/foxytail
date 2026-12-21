use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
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
    assert!(status.is_success(), "{path}: {value}");
    value
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn preferred_languages_choose_tracks_and_remember_title_choices() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    config.library_roots = vec![root.path().into()];
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let mut sessions = Vec::new();
    for (name, admin) in [("host", true), ("guest", false)] {
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: name.into(),
                child: false,
                birth_year: None,
                rating_offset: 0,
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
            auth::new_session(&state, account, profile, "Language test", false)
                .await
                .unwrap(),
        );
    }
    let server = tokio::spawn(
        axum::serve(
            listener,
            media_server::router(state.clone())
                .unwrap()
                .into_make_service(),
        )
        .into_future(),
    );
    let outcome = std::panic::AssertUnwindSafe(async {
        let token = &sessions[0].0;
        let media = root.path().join("media");
        let library = media.join("Movies").join("TV");
        let folder = library.join("Languages");
        tokio::fs::create_dir_all(&folder).await.unwrap();
        tokio::fs::write(
            folder.join("movie.nfo"),
            "<movie><title>Language Movie</title><year>2024</year></movie>",
        )
        .await
        .unwrap();
        let caption = root.path().join("caption.srt");
        tokio::fs::write(&caption, "1\n00:00:00,000 --> 00:00:02,000\nLine\n")
            .await
            .unwrap();
        let movie = folder.join("Language Movie.mkv");
        assert!(
            tokio::process::Command::new(&state.config.ffmpeg)
                .args(["-hide_banner", "-loglevel", "error", "-y"])
                .args(["-f", "lavfi", "-i", "testsrc2=size=128x72:rate=24:duration=2"])
                .args(["-f", "lavfi", "-i", "sine=frequency=440:duration=2"])
                .args(["-f", "lavfi", "-i", "sine=frequency=550:duration=2"])
                .args(["-f", "lavfi", "-i", "sine=frequency=660:duration=2"])
                .arg("-i")
                .arg(&caption)
                .arg("-i")
                .arg(&caption)
                .args(["-map", "0:v", "-map", "1:a", "-map", "2:a", "-map", "3:a"])
                .args(["-map", "4:s", "-map", "5:s"])
                .args(["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p"])
                .args(["-c:a", "aac", "-c:s", "srt"])
                .args(["-metadata:s:a:0", "language=eng", "-disposition:a:0", "default"])
                .args(["-metadata:s:a:1", "language=jpn", "-disposition:a:1", "0"])
                .args(["-metadata:s:a:2", "language=eng", "-metadata:s:a:2", "title=Director's Commentary", "-disposition:a:2", "0"])
                .args(["-metadata:s:s:0", "language=eng", "-metadata:s:s:0", "title=Forced", "-disposition:s:0", "0"])
                .args(["-metadata:s:s:1", "title=Deutsch", "-disposition:s:1", "0"])
                .arg(&movie)
                .status()
                .await
                .unwrap()
                .success()
        );
        let id = value(&origin, token, Method::POST, "/api/v1/libraries", json!({"name":"Movies","roots":[{"folder":media}]})).await["id"].as_str().unwrap().to_owned();
        jobs::scan_library(&state, id.parse().unwrap()).await.unwrap();
        let movies = value(&origin, token, Method::GET, &format!("/api/v1/movies?libraryId={id}"), Value::Null).await;
        let movie_id = movies["items"][0]["id"].as_str().unwrap().to_owned();
        let item: Uuid = sqlx::query_scalar("SELECT item_id FROM movie_items WHERE movie_id=$1")
            .bind(movie_id.parse::<Uuid>().unwrap())
            .fetch_one(&state.db)
            .await
            .unwrap();
        let tracks = value(&origin, token, Method::GET, &format!("/api/v1/items/{item}/tracks"), Value::Null).await;
        let file = tracks["files"][0]["fileId"].as_str().unwrap().to_owned();
        let described = &tracks["files"][0]["tracks"];
        assert_eq!(described[3]["commentary"], true);
        assert_eq!(described[4]["forced"], true);
        assert_eq!(described[5]["language"], "de");
        let caps = json!({"containers":["mp4"],"videoCodecs":["h264"],"audioCodecs":["aac"]});
        let automatic = || async {
            value(&origin, token, Method::POST, "/api/v1/playback-sessions", json!({"itemId":item,"capabilities":caps,"preferredTracks":true})).await["plan"].clone()
        };
        let defaults = value(&origin, token, Method::GET, "/api/v1/settings/playback-languages", Value::Null).await;
        assert_eq!(defaults["movies"]["subtitleMode"], "forced");
        assert_eq!(defaults["anime"]["audioLanguages"], json!(["ja"]));
        let plan = automatic().await;
        assert_eq!((plan["audioTrack"].clone(), plan["subtitleTrack"].clone()), (json!(1), json!(4)));
        assert_eq!(
            call(&origin, token, Method::POST, "/api/v1/playback-sessions", json!({"itemId":item,"fileId":file,"audioTrack":1,"capabilities":caps,"preferredTracks":true})).await.status(),
            422
        );
        let mut languages = defaults.clone();
        languages["movies"] = json!({"audioLanguages":["ja"],"subtitleMode":"foreign","subtitleLanguages":["de"],"hearingImpaired":false});
        assert_eq!(call(&origin, token, Method::PUT, "/api/v1/settings/playback-languages", languages.clone()).await.status(), 200);
        let mut invalid = languages.clone();
        invalid["series"]["audioLanguages"] = json!(["German"]);
        assert_eq!(call(&origin, token, Method::PUT, "/api/v1/settings/playback-languages", invalid).await.status(), 422);
        let plan = automatic().await;
        assert_eq!((plan["audioTrack"].clone(), plan["subtitleTrack"].clone()), (json!(2), json!(5)));
        let remembered_at = format!("/api/v1/items/{item}/languages");
        let remember = |choice: Value| {
            let mut choice = choice;
            choice["fileId"] = json!(file);
            call(&origin, token, Method::PUT, &remembered_at, choice)
        };
        assert_eq!(remember(json!({"audioTrack":1})).await.status(), 200);
        assert_eq!(remember(json!({"audioTrack":4})).await.status(), 422);
        let remembered = value(&origin, token, Method::GET, &format!("/api/v1/movies/{movie_id}/languages"), Value::Null).await;
        assert_eq!(remembered, json!({"audioLanguage":"en","subtitleMode":null,"subtitleLanguage":null}));
        let plan = automatic().await;
        assert_eq!((plan["audioTrack"].clone(), plan["subtitleTrack"].clone()), (json!(1), json!(5)));
        assert_eq!(remember(json!({"subtitles":{"track":null,"subtitleFileId":null}})).await.status(), 200);
        let plan = automatic().await;
        assert_eq!((plan["audioTrack"].clone(), plan["subtitleTrack"].clone()), (json!(1), Value::Null));
        let guest = sessions[1].1.profile_id;
        let guest_choices: i64 = sqlx::query_scalar("SELECT count(*) FROM profile_title_languages WHERE profile_id=$1")
            .bind(guest)
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(guest_choices, 0);
        assert_eq!(call(&origin, token, Method::DELETE, &format!("/api/v1/movies/{movie_id}/languages"), Value::Null).await.status(), 204);
        let forgotten = value(&origin, token, Method::GET, &format!("/api/v1/movies/{movie_id}/languages"), Value::Null).await;
        assert!(forgotten["audioLanguage"].is_null() && forgotten["subtitleMode"].is_null());
        let plan = automatic().await;
        assert_eq!((plan["audioTrack"].clone(), plan["subtitleTrack"].clone()), (json!(2), json!(5)));
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
            .bind(id.parse::<Uuid>().unwrap())
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '15 minutes' WHERE id=$1")
            .bind(sessions[0].1.session_id)
            .execute(&state.db)
            .await
            .unwrap();
        assert_eq!(remember(json!({"audioTrack":1})).await.status(), 200);
        let private: i64 = sqlx::query_scalar("SELECT count(*) FROM profile_title_languages")
            .fetch_one(&state.db)
            .await
            .unwrap();
        assert_eq!(private, 0);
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
        std::panic::resume_unwind(panic)
    }
}
