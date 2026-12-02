#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

async fn track<const N: usize>(ffmpeg: &str, path: &Path, tags: [(&str, &str); N]) {
    let mut command = tokio::process::Command::new(ffmpeg);
    command.args([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=1",
        "-c:a",
        "flac",
    ]);
    for (key, value) in [
        ("ALBUMARTIST", "Ensemble"),
        ("COMPOSER", "Composer"),
        ("ALBUM", "Test Album"),
        ("DATE", "2026-01-01"),
        ("GENRE", "Rock / Jazz"),
        (
            "MUSICBRAINZ_RELEASEGROUPID",
            "00000000-0000-4000-8000-000000000010",
        ),
    ]
    .into_iter()
    .chain(tags)
    {
        command.arg("-metadata").arg(format!("{key}={value}"));
    }
    assert!(command.arg(path).status().await.unwrap().success());
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn albums_editions_credits_pagination_metadata_and_library_access() {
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
            password: "Music catalog password".into(),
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
    let outcome=std::panic::AssertUnwindSafe(async {
        let client=Client::new();
        let login=client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"admin","password":"Music catalog password"})).send().await.unwrap();
        assert_eq!(login.status(),200);
        let cookie=login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity:Value=login.json().await.unwrap();
        let call=|method,path:String,body:Value|client.request(method,format!("{origin}{path}")).header("Cookie",&cookie).header("X-CSRF-Token",identity["csrf"].as_str().unwrap()).json(&body).send();
        let media=directory.path().join("media");let music=media.join("Music");
        let edition=music.join("deluxe");
        tokio::fs::create_dir_all(&edition).await.unwrap();
        let release_a="00000000-0000-4000-8000-000000000020";
        let release_b="00000000-0000-4000-8000-000000000021";
        let recording_a="00000000-0000-4000-8000-000000000030";
        track(&state.config.ffmpeg,&music.join("second.flac"),[("TITLE","Second"),("MUSICBRAINZ_ALBUMID",release_a),("MUSICBRAINZ_TRACKID","00000000-0000-4000-8000-000000000031"),("DISCNUMBER","1/2"),("TRACKNUMBER","2/2"),("EDITION","Original"),("ARTIST","Track artist")]).await;
        track(&state.config.ffmpeg,&music.join("first.flac"),[("TITLE","First"),("MUSICBRAINZ_ALBUMID",release_a),("MUSICBRAINZ_TRACKID",recording_a),("DISCNUMBER","1/2"),("TRACKNUMBER","1/2"),("EDITION","Original"),("ARTIST","Track artist")]).await;
        track(&state.config.ffmpeg,&music.join("third.flac"),[("TITLE","Third"),("MUSICBRAINZ_ALBUMID",release_a),("MUSICBRAINZ_TRACKID","00000000-0000-4000-8000-000000000032"),("DISCNUMBER","2/2"),("TRACKNUMBER","1/1"),("EDITION","Original"),("ARTIST","AC/DC")]).await;
        track(&state.config.ffmpeg,&edition.join("first.flac"),[("TITLE","First deluxe"),("MUSICBRAINZ_ALBUMID",release_b),("MUSICBRAINZ_TRACKID",recording_a),("DISCNUMBER","1/1"),("TRACKNUMBER","1/1"),("EDITION","Deluxe"),("ARTIST","Track artist"),("LABEL","Blue Note")]).await;
        let original=jobs::fingerprint(&music.join("first.flac")).await.unwrap();
        let created=call(Method::POST,"/api/v1/libraries".into(),json!({"name":"Music","roots":[{"folder":media}]})).await.unwrap();
        assert_eq!(created.status(),200);
        let library:Value=created.json().await.unwrap();
        let library_id:Uuid=library["id"].as_str().unwrap().parse().unwrap();
        for _ in 0..2 { assert!(job_dispatch::run_next(&state).await.unwrap()); }
        let albums:Value=call(Method::GET,"/api/v1/music/releases".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(albums["items"].as_array().unwrap().len(),2);
        assert!(albums["next_cursor"].is_null());
        assert_eq!(albums["items"][0]["group_id"],albums["items"][1]["group_id"]);
        let album=albums["items"].as_array().unwrap().iter().find(|album|album["edition"]=="Original").unwrap();
        assert_eq!(album["track_count"],3);
        assert_eq!(album["disc_count"],2);
        assert_eq!(album["year"],2026);
        let album_id=album["id"].as_str().unwrap();
        let detail:Value=call(Method::GET,format!("/api/v1/music/releases/{album_id}"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(detail["discs"][0]["number"],1);
        assert_eq!(detail["discs"][1]["number"],2);
        let mut ordered=Vec::new();
        let mut cursor=String::new();
        let mut first=None;
        loop {
            let page:Value=call(Method::GET,format!("/api/v1/music/releases/{album_id}/tracks?limit=1{cursor}"),Value::Null).await.unwrap().json().await.unwrap();
            assert_eq!(page["items"].as_array().unwrap().len(),1);
            let item=page["items"][0].clone();
            if first.is_none(){first=Some(item.clone());}
            ordered.push(item["item"]["title"].as_str().unwrap().to_owned());
            if let Some(next)=page["next_cursor"].as_str(){cursor=format!("&cursor={next}");}else{break;}
        }
        assert_eq!(ordered,vec!["First","Second","Third"]);
        let first=first.unwrap();
        let first_id=first["item"]["id"].as_str().unwrap();
        assert_eq!(first["recording_external_id"],recording_a);
        assert!(first["credits"].as_array().unwrap().iter().any(|credit|credit["role"]=="composer"&&credit["name"]=="Composer"));
        let mut artist_names=Vec::new();
        let mut cursor=String::new();
        loop {
            let page:Value=call(Method::GET,format!("/api/v1/music/artists?limit=1{cursor}"),Value::Null).await.unwrap().json().await.unwrap();
            artist_names.push(page["items"][0]["name"].as_str().unwrap().to_owned());
            if let Some(next)=page["next_cursor"].as_str(){cursor=format!("&cursor={next}");}else{break;}
        }
        assert_eq!(artist_names,vec!["AC/DC","Composer","Ensemble","Track artist"]);
        let artist:Value=call(Method::GET,"/api/v1/music/artists?query=Ensemble".into(),Value::Null).await.unwrap().json().await.unwrap();
        let artist_id=artist["items"][0]["id"].as_str().unwrap();
        assert_eq!(artist["items"][0]["track_count"],4);
        assert_eq!(artist["items"][0]["recording_count"],3);
        assert_eq!(artist["items"][0]["release_count"],2);
        let filtered:Value=call(Method::GET,format!("/api/v1/music/releases?artist_id={artist_id}&limit=1"),Value::Null).await.unwrap().json().await.unwrap();
        assert!(filtered["next_cursor"].is_string());
        assert_eq!(call(Method::GET,format!("/api/v1/music/artists?cursor={}",Uuid::new_v4()),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::GET,format!("/api/v1/music/releases/{album_id}/tracks?cursor={}",Uuid::new_v4()),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::GET,"/api/v1/music/releases?limit=201".into(),Value::Null).await.unwrap().status(),400);
        assert_eq!(album["genres"],json!(["Jazz","Rock"]));
        for (path,expected) in [("/api/v1/music/releases?genre=rock",2),("/api/v1/music/releases?label=blue%20note",1),("/api/v1/music/releases?year=2026&genre=jazz",2),("/api/v1/music/releases?year=1999",0)] {
            let page:Value=call(Method::GET,path.into(),Value::Null).await.unwrap().json().await.unwrap();
            assert_eq!(page["items"].as_array().unwrap().len(),expected,"{path}");
        }
        assert_eq!(call(Method::GET,"/api/v1/music/releases?year=0".into(),Value::Null).await.unwrap().status(),400);
        let facets:Value=call(Method::GET,"/api/v1/music/facets".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(facets["genres"],json!([{"name":"Jazz","count":2},{"name":"Rock","count":2}]));
        let first_uuid:Uuid=first_id.parse().unwrap();
        let xmin:String=sqlx::query_scalar("SELECT xmin::text FROM music_tracks WHERE item_id=$1").bind(first_uuid).fetch_one(&state.db).await.unwrap();
        jobs::scan_library(&state,library_id).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT xmin::text FROM music_tracks WHERE item_id=$1").bind(first_uuid).fetch_one(&state.db).await.unwrap(),xmin);
        let mut metadata=first["item"]["metadata"].clone();
        metadata["artist_credits"]=json!([{"name":"Guest one","canonical_name":"Canonical artist","artist_id":"00000000-0000-4000-8000-000000000040","joinphrase":" feat. "},{"name":"Guest two"}]);
        let edited=call(Method::PATCH,format!("/api/v1/items/{first_id}"),json!({"title":"Retitled","metadata":metadata,"locked_fields":["title","artist_credits"]})).await.unwrap();
        assert_eq!(edited.status(),204);
        let updated:Value=call(Method::GET,format!("/api/v1/music/releases/{album_id}/tracks"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(updated["items"][0]["item"]["title"],"Retitled");
        assert_eq!(updated["items"][0]["recording_title"],first["recording_title"]);
        assert!(updated["items"][0]["credits"].as_array().unwrap().iter().any(|credit|credit["name"]=="Guest one"&&credit["joinphrase"]==" feat. "));
        let canonical:Value=call(Method::GET,"/api/v1/music/artists?query=Canonical artist".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(canonical["items"][0]["name"],"Canonical artist");
        let history:Value=call(Method::GET,format!("/api/v1/items/{first_id}/metadata/history"),Value::Null).await.unwrap().json().await.unwrap();
        let restore=history.as_array().unwrap().iter().find(|entry|entry["previous"]["title"]=="First").unwrap()["id"].as_i64().unwrap();
        assert_eq!(call(Method::POST,format!("/api/v1/items/{first_id}/metadata/history/{restore}/restore"),Value::Null).await.unwrap().status(),204);
        let restored:Value=call(Method::GET,format!("/api/v1/music/releases/{album_id}/tracks"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(restored["items"][0]["item"]["title"],"First");
        assert!(!restored.to_string().contains("Guest one"));
        assert_eq!(jobs::fingerprint(&music.join("first.flac")).await.unwrap(),original);
        let clear=call(Method::POST,"/api/v1/accounts".into(),json!({"username":"listener","password":"Listener catalog password","adult":false})).await.unwrap();
        assert_eq!(clear.status(),200);
        let listener_login=client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"listener","password":"Listener catalog password"})).send().await.unwrap();
        let listener_cookie=listener_login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let listener_identity:Value=listener_login.json().await.unwrap();
        let read=|path:String|client.get(format!("{origin}{path}")).header("Cookie",&listener_cookie).send();
        let denied:Value=read("/api/v1/music/artists".into()).await.unwrap().json().await.unwrap();
        assert!(denied["items"].as_array().unwrap().is_empty());
        assert_eq!(read(format!("/api/v1/music/releases/{album_id}")).await.unwrap().status(),404);
        assert_eq!(call(Method::PUT,format!("/api/v1/libraries/{library_id}/grants"),json!({"account_id":listener_identity["account_id"],"allow":true})).await.unwrap().status(),204);
        assert_eq!(read(format!("/api/v1/music/releases/{album_id}")).await.unwrap().status(),200);
        assert_eq!(call(Method::PUT,format!("/api/v1/libraries/{library_id}/grants"),json!({"account_id":listener_identity["account_id"],"allow":false})).await.unwrap().status(),204);
        assert_eq!(read(format!("/api/v1/music/artists/{artist_id}")).await.unwrap().status(),404);
        assert_eq!(read(format!("/api/v1/music/releases/{album_id}/tracks")).await.unwrap().status(),404);
        tokio::fs::remove_file(music.join("third.flac")).await.unwrap();
        jobs::scan_library(&state,library_id).await.unwrap();
        let remaining:Value=call(Method::GET,format!("/api/v1/music/releases/{album_id}"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(remaining["release"]["track_count"],2);
        assert_eq!(remaining["discs"].as_array().unwrap().len(),1);
        sqlx::query("DELETE FROM music_tracks WHERE library_id=$1").bind(library_id).execute(&state.db).await.unwrap();
        media_server::music::index::rebuild(&state,library_id).await.unwrap();
        assert_eq!(call(Method::GET,format!("/api/v1/music/releases/{album_id}"),Value::Null).await.unwrap().status(),200);
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library_id).execute(&state.db).await.unwrap();
        let private:Value=call(Method::GET,"/api/v1/music/artists".into(),Value::Null).await.unwrap().json().await.unwrap();
        assert!(private["items"].as_array().unwrap().is_empty());
        assert_eq!(call(Method::GET,format!("/api/v1/music/artists/{artist_id}"),Value::Null).await.unwrap().status(),404);
        assert_eq!(call(Method::GET,format!("/api/v1/music/releases/{album_id}"),Value::Null).await.unwrap().status(),404);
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
