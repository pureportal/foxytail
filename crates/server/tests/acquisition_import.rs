#[path = "support/job_dispatch.rs"]
mod job_dispatch;

use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs, security,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis and FFmpeg in an isolated schema"]
async fn imports_verified_downloads_with_resumable_manifests_and_scoped_availability() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().to_owned();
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
            password: "Import test password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "viewer".into(),
            password: "Viewer test password".into(),
            adult: false,
            admin: false,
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
        let login=client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"admin","password":"Import test password"})).send().await.unwrap();
        let cookie=login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let identity:Value=login.json().await.unwrap();
        let profile:Uuid=serde_json::from_value(identity["profile_id"].clone()).unwrap();
        let call=|method,path:String,body:Value|client.request(method,format!("{origin}{path}")).header("Cookie",&cookie).header("X-CSRF-Token",identity["csrf"].as_str().unwrap()).json(&body).send();
        let incoming=directory.path().join("incoming"); let root=directory.path().join("music");
        tokio::fs::create_dir(&incoming).await.unwrap(); tokio::fs::create_dir(&root).await.unwrap();
        let library=Uuid::new_v4();
        let canonical_root=jobs::safe_path(directory.path(),&root).await.unwrap();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name,managed) VALUES($1,'Music',true) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path) SELECT gen_random_uuid(),id,'music',$2 FROM library").bind(library).bind(canonical_root.to_str().unwrap()).execute(&state.db).await.unwrap();
        let nested=root.join("nested");tokio::fs::create_dir(&nested).await.unwrap();
        for forbidden in [&nested,directory.path()] {assert_eq!(call(Method::POST,"/api/v1/libraries".into(),json!({"name":"Overlapping library","managed":false,"folders":[{"kind":"movie","path":forbidden}]})).await.unwrap().status(),409);}
        assert_eq!(call(Method::POST,"/api/v1/integrations".into(),json!({"kind":"sabnzbd","name":"Invalid mapping","base_url":"http://127.0.0.1:9","secret":"test","options":{"download_path":{"remote_root":"/downloads","local_root":root}}})).await.unwrap().status(),409);
        let integration=Uuid::new_v4();
        let canonical_incoming=jobs::safe_path(directory.path(),&incoming).await.unwrap();
        let options=json!({"download_path":{"remote_root":"/downloads","local_root":canonical_incoming}});
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'sabnzbd','Import boundary','http://127.0.0.1:9',$2,$3)").bind(integration).bind(security::encrypt("test",&state.config.master_key).unwrap()).bind(options).execute(&state.db).await.unwrap();
        let acquisition=Uuid::new_v4(); let request=Uuid::new_v4(); let nzo=Uuid::new_v4();
        let folder=format!("foxytail-{acquisition}"); let source=incoming.join(&folder);
        tokio::fs::create_dir(&source).await.unwrap();
        for (name,tone) in [("one.flac","440"),("two.flac","880")] { assert!(tokio::process::Command::new(&state.config.ffmpeg).args(["-hide_banner","-loglevel","error","-y","-f","lavfi","-i",&format!("sine=frequency={tone}:duration=1"),"-c:a","flac"]).arg(source.join(name)).status().await.unwrap().success()); }
        let original=jobs::fingerprint(&source.join("one.flac")).await.unwrap();
        let pristine=directory.path().join("pristine");tokio::fs::create_dir(&pristine).await.unwrap();
        for name in ["one.flac","two.flac"] {tokio::fs::copy(source.join(name),pristine.join(name)).await.unwrap();}
        for forbidden in [&source.join("one.flac"), &root.join("nested")] {
            assert_eq!(call(Method::POST,"/api/v1/imports".into(),json!({"library_id":library,"source":forbidden})).await.unwrap().status(),400);
        }
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'music','Requested album','validating')").bind(request).bind(profile).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)").bind(request).bind(profile).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status,source_directory) VALUES($1,$2,$3,'release',$4,'validating',$5)").bind(acquisition).bind(request).bind(integration).bind(nzo.to_string()).bind(format!("/downloads/{folder}")).execute(&state.db).await.unwrap();
        let route=format!("/api/v1/integrations/{integration}/action");
        assert_eq!(call(Method::POST,route.clone(),json!({"action":"import","download_id":nzo})).await.unwrap().status(),200);
        assert!(job_dispatch::run_next(&state).await.unwrap());
        let detail:Value=call(Method::GET,format!("/api/v1/requests/{request}"),Value::Null).await.unwrap().json().await.unwrap();
        assert_eq!(detail["request"]["status"],"available"); assert_eq!(detail["items"].as_array().unwrap().len(),2);
        assert_eq!(jobs::fingerprint(&root.join(&folder).join("one.flac")).await.unwrap(),original);
        assert_eq!(jobs::fingerprint(&source.join("one.flac")).await.unwrap(),original);
        assert_eq!(call(Method::POST,"/api/v1/imports".into(),json!({"library_id":library,"source":root.join(&folder).join("one.flac")})).await.unwrap().status(),400);
        media_server::acquisition_import::run(&state,acquisition).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM import_journal WHERE acquisition_id=$1").bind(acquisition).fetch_one(&state.db).await.unwrap(),2);
        let viewer_login=client.post(format!("{origin}/api/v1/auth/login")).json(&json!({"username":"viewer","password":"Viewer test password"})).send().await.unwrap();
        let viewer_cookie=viewer_login.headers()["set-cookie"].to_str().unwrap().split(';').next().unwrap().to_owned();
        let viewer_identity:Value=viewer_login.json().await.unwrap(); let viewer:Uuid=serde_json::from_value(viewer_identity["profile_id"].clone()).unwrap();
        sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)").bind(request).bind(viewer).execute(&state.db).await.unwrap();
        let viewer_detail=||client.get(format!("{origin}/api/v1/requests/{request}")).header("Cookie",&viewer_cookie).send();
        let filtered:Value=viewer_detail().await.unwrap().json().await.unwrap();assert_eq!(filtered["items"],json!([]));
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library).bind(viewer).execute(&state.db).await.unwrap();
        let granted:Value=viewer_detail().await.unwrap().json().await.unwrap();assert_eq!(granted["items"].as_array().unwrap().len(),2);
        let failed=Uuid::new_v4();let failed_request=Uuid::new_v4();let failed_folder=format!("foxytail-{failed}");let failed_source=incoming.join(&failed_folder);tokio::fs::create_dir(&failed_source).await.unwrap();
        tokio::fs::write(failed_source.join("invalid.flac"),b"This is not media").await.unwrap();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'music','Bad download','validating')").bind(failed_request).bind(profile).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status,source_directory,library_id) VALUES($1,$2,$3,'bad',$4,'validating',$5,$6)").bind(failed).bind(failed_request).bind(integration).bind(Uuid::new_v4().to_string()).bind(format!("/downloads/{failed_folder}")).bind(library).execute(&state.db).await.unwrap();
        assert!(media_server::acquisition_import::run(&state,failed).await.is_err());
        assert!(!root.join(&failed_folder).exists());
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM requests WHERE id=$1").bind(failed_request).fetch_one(&state.db).await.unwrap(),"needs_attention");
        tokio::fs::copy(pristine.join("one.flac"),failed_source.join("invalid.flac")).await.unwrap();
        sqlx::query("UPDATE acquisitions SET source_directory=$2 WHERE id=$1").bind(failed).bind(format!("/downloads/{failed_folder}/invalid.flac")).execute(&state.db).await.unwrap();
        media_server::acquisition_import::run(&state,failed).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM requests WHERE id=$1").bind(failed_request).fetch_one(&state.db).await.unwrap(),"available");
        let interrupted=Uuid::new_v4();let interrupted_request=Uuid::new_v4();let interrupted_folder=format!("foxytail-{interrupted}");let interrupted_source=incoming.join(&interrupted_folder);let interrupted_target=root.join(&interrupted_folder);
        tokio::fs::create_dir(&interrupted_source).await.unwrap();tokio::fs::create_dir(&interrupted_target).await.unwrap();
        for name in ["one.flac","two.flac"] {tokio::fs::copy(pristine.join(name),interrupted_source.join(name)).await.unwrap();}
        tokio::fs::write(interrupted_target.join("two.flac"),b"Existing destination must be retained").await.unwrap();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'music','Interrupted import','validating')").bind(interrupted_request).bind(profile).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status,source_directory,library_id) VALUES($1,$2,$3,'interrupted',$4,'validating',$5,$6)").bind(interrupted).bind(interrupted_request).bind(integration).bind(Uuid::new_v4().to_string()).bind(format!("/downloads/{interrupted_folder}")).bind(library).execute(&state.db).await.unwrap();
        assert!(media_server::acquisition_import::run(&state,interrupted).await.is_err());
        assert_eq!(jobs::fingerprint(&interrupted_target.join("one.flac")).await.unwrap(),original);
        assert_eq!(tokio::fs::read(interrupted_target.join("two.flac")).await.unwrap(),b"Existing destination must be retained");
        let manifest:Value=sqlx::query_scalar("SELECT details->'import_manifest' FROM acquisitions WHERE id=$1").bind(interrupted).fetch_one(&state.db).await.unwrap();
        assert_eq!(manifest[0]["fingerprint"],original);
        let journal:Uuid=sqlx::query_scalar("SELECT id FROM import_journal WHERE acquisition_id=$1 AND destination LIKE '%two.flac'").bind(interrupted).fetch_one(&state.db).await.unwrap();
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT error_code FROM import_journal WHERE id=$1").bind(journal).fetch_one(&state.db).await.unwrap(),"import_failed");
        let approved=tokio::fs::read(interrupted_source.join("two.flac")).await.unwrap();
        tokio::fs::copy(pristine.join("one.flac"),interrupted_source.join("two.flac")).await.unwrap();
        assert!(media_server::acquisition_import::run(&state,interrupted).await.is_err());
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM requests WHERE id=$1").bind(interrupted_request).fetch_one(&state.db).await.unwrap(),"needs_attention");
        tokio::fs::write(interrupted_source.join("two.flac"),approved).await.unwrap();
        tokio::fs::remove_file(interrupted_target.join("two.flac")).await.unwrap();
        assert_eq!(call(Method::POST,format!("/api/v1/imports/{journal}/retry"),Value::Null).await.unwrap().status(),202);
        while job_dispatch::run_next(&state).await.unwrap() {}
        assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM requests WHERE id=$1").bind(interrupted_request).fetch_one(&state.db).await.unwrap(),"available");
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM import_journal WHERE acquisition_id=$1 AND state='published'").bind(interrupted).fetch_one(&state.db).await.unwrap(),2);
        assert!(sqlx::query_scalar::<_,bool>("SELECT bool_and(error_code IS NULL) FROM import_journal WHERE acquisition_id=$1").bind(interrupted).fetch_one(&state.db).await.unwrap());
        let aac=root.join("third.AAC");
        assert!(tokio::process::Command::new(&state.config.ffmpeg).args(["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","sine=frequency=660:duration=1","-c:a","aac","-f","adts"]).arg(&aac).status().await.unwrap().success());
        jobs::scan_library(&state,library).await.unwrap();
        let aac=jobs::safe_path(directory.path(),&aac).await.unwrap();
        assert!(sqlx::query_scalar::<_,bool>("SELECT EXISTS(SELECT 1 FROM media_files WHERE path=$1 AND available)").bind(aac.to_str().unwrap()).fetch_one(&state.db).await.unwrap());
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        let protected:Value=call(Method::GET,format!("/api/v1/requests/{request}"),Value::Null).await.unwrap().json().await.unwrap();assert_eq!(protected["items"],json!([]));
        let hidden:Value=call(Method::GET,"/api/v1/imports".into(),Value::Null).await.unwrap().json().await.unwrap();assert_eq!(hidden,json!([]));
        assert_eq!(call(Method::POST,format!("/api/v1/imports/{journal}/retry"),Value::Null).await.unwrap().status(),404);
        sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '5 minutes' WHERE id=$1").bind(serde_json::from_value::<Uuid>(identity["session_id"].clone()).unwrap()).execute(&state.db).await.unwrap();
        sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)").bind(library).bind(profile).execute(&state.db).await.unwrap();
        let visible:Value=call(Method::GET,"/api/v1/imports".into(),Value::Null).await.unwrap().json().await.unwrap();assert_eq!(visible.as_array().unwrap().len(),5);
        let generic=directory.path().join("incoming-manual.flac");tokio::fs::copy(pristine.join("one.flac"),&generic).await.unwrap();
        assert_eq!(call(Method::POST,"/api/v1/imports".into(),json!({"library_id":library,"source":generic})).await.unwrap().status(),400);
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
