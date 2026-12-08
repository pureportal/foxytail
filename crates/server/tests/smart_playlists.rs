#[allow(dead_code)]
#[path = "support/licence.rs"]
mod licence;
#[path = "support/server.rs"]
mod server;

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
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn rules_follow_catalog_scope_favorites_availability_and_revisions() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let mut state = media_server::connect(config, true).await.unwrap();
    state.licence = std::sync::Arc::new(licence::plus(&state.config.licence_directory()));
    let (state, origin, task) = server::serve(state).await;
    let result = std::panic::AssertUnwindSafe(async {
        let owner = auth::insert_account(&state,AccountInput{name:None,child:false,birth_year:None,rating_offset:0,username:"playlist-owner".into(),password:security::token(),admin:true,adult:true}).await.unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(owner).fetch_one(&state.db).await.unwrap();
        let (token, _) = auth::new_session(&state,owner,profile,"Playlist owner",false).await.unwrap();
        let viewer = auth::insert_account(&state,AccountInput{name:None,child:false,birth_year:None,rating_offset:0,username:"playlist-listener".into(),password:security::token(),admin:false,adult:false}).await.unwrap();
        let viewer_profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(viewer).fetch_one(&state.db).await.unwrap();
        let (viewer_token, _) = auth::new_session(&state,viewer,viewer_profile,"Playlist listener",false).await.unwrap();
        let client = Client::new();
        let call = |token: &str, method:Method, path:String, body:Value| client.request(method,format!("{origin}{path}")).bearer_auth(token).json(&body).send();
        let library = Uuid::new_v4();
        let other_library = Uuid::new_v4();
        let protected_library = Uuid::new_v4();
        for (id,name,protected) in [(library,"Main",false),(other_library,"Other",false),(protected_library,"Private",true)] {
            sqlx::query("WITH library AS (INSERT INTO libraries(id,name,protected) VALUES($1,$2,$4) RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'music',$3,'music',$3 FROM library").bind(id).bind(name).bind(root.path().join(name).to_str().unwrap()).bind(protected).execute(&state.db).await.unwrap();
        }
        sqlx::query("INSERT INTO library_grants(profile_id,library_id) VALUES($1,$2)").bind(viewer_profile).bind(library).execute(&state.db).await.unwrap();
        let mut items = Vec::new();
        for (title,scope,available) in [("Aurora",library,true),("Beacon",library,true),("100% Real",library,true),("1000 Real",library,true),("Aurora Gone",library,false),("Aurora Annex",other_library,true),("Aurora Private",protected_library,true)] {
            let id = Uuid::new_v4();
            sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'music',$3,$3)").bind(id).bind(scope).bind(title).execute(&state.db).await.unwrap();
            sqlx::query("INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe,available) VALUES($1,$2,$3,1,$4,$4,'{}',$5)").bind(Uuid::new_v4()).bind(id).bind(root.path().join(format!("{id}.flac")).to_str().unwrap()).bind(id.simple().to_string().repeat(2)).bind(available).execute(&state.db).await.unwrap();
            items.push(id);
        }
        sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2),($3,$4)").bind(profile).bind(items[0]).bind(viewer_profile).bind(items[1]).execute(&state.db).await.unwrap();
        let rules = json!({"mode":"all","conditions":[{"field":"library","id":library},{"field":"title","contains":"  Aurora  "}]});
        let response=call(&token,Method::POST,"/api/v1/music/playlists".into(),json!({"name":"  Night  ","definition":{"kind":"smart","rules":rules}})).await.unwrap();
        assert_eq!(response.status(),200);
        let id=response.json::<Value>().await.unwrap()["id"].as_str().unwrap().to_owned();
        let path=format!("/api/v1/music/playlists/{id}");
        let first=call(&token,Method::GET,path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(first["name"],"Night");assert_eq!(first["kind"],"smart");assert_eq!(first["revision"],1);
        assert_eq!(first["rules"]["conditions"][1]["contains"],"Aurora");
        assert_eq!(first["items"].as_array().unwrap().len(),1);assert_eq!(first["items"][0]["id"],items[0].to_string());assert_eq!(first["has_more"],false);
        let definitions = [
            (json!({"mode":"any","conditions":[{"field":"favorite"},{"field":"title","contains":"Beacon"}]}),vec![items[0],items[1]]),
            (json!({"mode":"all","conditions":[{"field":"favorite"}]}),vec![items[0]]),
            (json!({"mode":"all","conditions":[{"field":"title","contains":"100%"}]}),vec![items[2]]),
            (json!({"mode":"all","conditions":[{"field":"title","contains":"%' OR 1=1 --"}]}),vec![]),
        ];
        let mut revision=1;
        for (rules,expected) in definitions {
            assert_eq!(call(&token,Method::PUT,path.clone(),json!({"revision":revision,"name":"Night","definition":{"kind":"smart","rules":rules}})).await.unwrap().status(),204);
            revision+=1;
            let value=call(&token,Method::GET,path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
            let actual:Vec<Uuid>=value["items"].as_array().unwrap().iter().map(|item|Uuid::parse_str(item["id"].as_str().unwrap()).unwrap()).collect();
            assert_eq!(actual,expected);assert_eq!(value["revision"],revision);
        }
        let favorite=json!({"mode":"all","conditions":[{"field":"favorite"}]});
        assert_eq!(call(&token,Method::PUT,path.clone(),json!({"revision":revision,"name":"Favorites","definition":{"kind":"smart","rules":favorite}})).await.unwrap().status(),204);
        revision+=1;
        sqlx::query("DELETE FROM favorites WHERE profile_id=$1").bind(profile).execute(&state.db).await.unwrap();
        let changed=call(&token,Method::GET,path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert!(changed["items"].as_array().unwrap().is_empty());assert_eq!(changed["revision"],revision);
        assert_eq!(call(&token,Method::PUT,path.clone(),json!({"revision":1,"name":"Stale","definition":{"kind":"smart","rules":favorite}})).await.unwrap().status(),409);
        assert_eq!(call(&token,Method::DELETE,format!("{path}?revision=1"),Value::Null).await.unwrap().status(),409);
        assert_eq!(call(&token,Method::PUT,path.clone(),json!({"revision":revision,"name":"Changed kind","definition":{"kind":"manual","items":[]}})).await.unwrap().status(),400);
        for method in [Method::GET,Method::PUT,Method::DELETE] {
            assert_eq!(call(&viewer_token,method,format!("{path}?revision={revision}"),json!({"revision":revision,"name":"Not owned","definition":{"kind":"smart","rules":favorite}})).await.unwrap().status(),404);
        }
        let viewer_rules=json!({"mode":"any","conditions":[{"field":"title","contains":"Aurora"},{"field":"favorite"}]});
        let response=call(&viewer_token,Method::POST,"/api/v1/music/playlists".into(),json!({"name":"Listener","definition":{"kind":"smart","rules":viewer_rules}})).await.unwrap();
        assert_eq!(response.status(),200);
        let viewer_id=response.json::<Value>().await.unwrap()["id"].as_str().unwrap().to_owned();
        let viewer_path=format!("/api/v1/music/playlists/{viewer_id}");
        let scoped=call(&viewer_token,Method::GET,viewer_path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(scoped["items"].as_array().unwrap().len(),2);
        assert_eq!(scoped["items"][0]["id"],items[0].to_string());assert_eq!(scoped["items"][1]["id"],items[1].to_string());
        sqlx::query("UPDATE libraries SET available=false WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        let unavailable=call(&viewer_token,Method::GET,viewer_path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert!(unavailable["items"].as_array().unwrap().is_empty());
        sqlx::query("UPDATE libraries SET available=true WHERE id=$1").bind(library).execute(&state.db).await.unwrap();
        sqlx::query("DELETE FROM library_grants WHERE profile_id=$1").bind(viewer_profile).execute(&state.db).await.unwrap();
        let revoked=call(&viewer_token,Method::GET,viewer_path,Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert!(revoked["items"].as_array().unwrap().is_empty());
        for invalid in [json!({"mode":"all","conditions":[]}),json!({"mode":"all","conditions":[{"field":"year","from":2026,"to":2020}]}),json!({"mode":"all","conditions":[{"field":"title","contains":"\n"}]}),json!({"mode":"any","conditions":vec![json!({"field":"favorite"});17]})] {
            assert_eq!(call(&token,Method::POST,"/api/v1/music/playlists".into(),json!({"name":"Invalid","definition":{"kind":"smart","rules":invalid}})).await.unwrap().status(),400);
        }
        let response=call(&token,Method::POST,"/api/v1/music/playlists".into(),json!({"name":"Manual","definition":{"kind":"manual","items":[items[1],items[0]]}})).await.unwrap();
        assert_eq!(response.status(),200);
        let manual=response.json::<Value>().await.unwrap()["id"].as_str().unwrap().to_owned();
        let manual=call(&token,Method::GET,format!("/api/v1/music/playlists/{manual}"),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(manual["kind"],"manual");assert!(manual.get("rules").is_none());assert_eq!(manual["items"][0]["id"],items[1].to_string());
        let list=call(&token,Method::GET,"/api/v1/music/playlists".into(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert!(list["items"].as_array().unwrap().iter().all(|value|value.get("items").is_none()&&value.get("rules").is_none()&&value["revision"].is_i64()));
        let update=|name|call(&token,Method::PUT,path.clone(),json!({"revision":revision,"name":name,"definition":{"kind":"smart","rules":favorite}}));
        let (left,right)=tokio::join!(update("First editor"),update("Second editor"));
        let mut statuses=[left.unwrap().status().as_u16(),right.unwrap().status().as_u16()];statuses.sort();assert_eq!(statuses,[204,409]);
        assert_eq!(call(&token,Method::DELETE,format!("{path}?revision={revision}"),Value::Null).await.unwrap().status(),409);
        assert_eq!(call(&token,Method::DELETE,format!("{path}?revision={}",revision+1),Value::Null).await.unwrap().status(),204);
        assert_eq!(call(&token,Method::GET,path,Value::Null).await.unwrap().status(),404);
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis/FFmpeg and an isolated schema"]
async fn credit_roles_albums_and_years_follow_real_scanned_music() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let music = root.path().join("music");
    tokio::fs::create_dir_all(&music).await.unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let mut state = media_server::connect(config, true).await.unwrap();
    state.licence = std::sync::Arc::new(licence::plus(&state.config.licence_directory()));
    let (state, origin, task) = server::serve(state).await;
    let result = std::panic::AssertUnwindSafe(async {
        let owner=auth::insert_account(&state,AccountInput{name:None,child:false,birth_year:None,rating_offset:0,username:"music-rules".into(),password:security::token(),admin:true,adult:true}).await.unwrap();
        let profile:Uuid=sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(owner).fetch_one(&state.db).await.unwrap();
        let (token,_)=auth::new_session(&state,owner,profile,"Music rules",false).await.unwrap();
        let client=Client::new();
        let call=|method:Method,path:String,body:Value|client.request(method,format!("{origin}{path}")).bearer_auth(&token).json(&body).send();
        for (file,title,artist,album,year) in [("alpha.flac","Alpha Song","North Wind","First Light","2020"),("beta.flac","Beta Song","Other Wind","Later Light","2024")] {
            let mut process=tokio::process::Command::new(&state.config.ffmpeg);
            process.args(["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","sine=frequency=440:duration=1","-c:a","flac"]);
            for (key,value) in [("TITLE",title),("ARTIST",artist),("COMPOSER",artist),("ALBUMARTIST",artist),("ALBUM",album),("DATE",year),("TRACKNUMBER","1")] {
                process.arg("-metadata").arg(format!("{key}={value}"));
            }
            assert!(process.arg(music.join(file)).status().await.unwrap().success());
        }
        let library=Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Scanned music') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'music',$2,'music',$2 FROM library").bind(library).bind(music.to_str().unwrap()).execute(&state.db).await.unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let initial=json!({"mode":"all","conditions":[{"field":"album","contains":"first light"}]});
        let response=call(Method::POST,"/api/v1/music/playlists".into(),json!({"name":"Scanned rules","definition":{"kind":"smart","rules":initial}})).await.unwrap();
        assert_eq!(response.status(),200);
        let id=response.json::<Value>().await.unwrap()["id"].as_str().unwrap().to_owned();
        let path=format!("/api/v1/music/playlists/{id}");
        let initial=call(Method::GET,path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(initial["items"].as_array().unwrap().len(),1);assert_eq!(initial["items"][0]["title"],"Alpha Song");
        let cases=[
            (json!({"mode":"all","conditions":[{"field":"artist","contains":"North Wind"}]}),vec!["Alpha Song"]),
            (json!({"mode":"all","conditions":[{"field":"artist","contains":"North Wind","role":"composer"}]}),vec!["Alpha Song"]),
            (json!({"mode":"all","conditions":[{"field":"artist","contains":"North Wind","role":"conductor"}]}),vec![]),
            (json!({"mode":"all","conditions":[{"field":"year","from":2023,"to":2025}]}),vec!["Beta Song"]),
            (json!({"mode":"all","conditions":[{"field":"year","to":2020}]}),vec!["Alpha Song"]),
            (json!({"mode":"all","conditions":[{"field":"year","from":2023},{"field":"artist","contains":"North Wind"}]}),vec![]),
            (json!({"mode":"any","conditions":[{"field":"year","from":2023},{"field":"artist","contains":"North Wind"}]}),vec!["Alpha Song","Beta Song"]),
        ];
        let mut revision=1;
        for (rules,expected) in cases {
            assert_eq!(call(Method::PUT,path.clone(),json!({"revision":revision,"name":"Scanned rules","definition":{"kind":"smart","rules":rules}})).await.unwrap().status(),204);
            revision+=1;
            let value=call(Method::GET,path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
            let actual:Vec<_>=value["items"].as_array().unwrap().iter().map(|item|item["title"].as_str().unwrap()).collect();
            assert_eq!(actual,expected);
        }
        sqlx::query("UPDATE music_artists SET name='Canonical North' WHERE library_id=$1 AND name='North Wind'").bind(library).execute(&state.db).await.unwrap();
        let canonical=json!({"mode":"all","conditions":[{"field":"artist","contains":"Canonical North","role":"composer"}]});
        assert_eq!(call(Method::PUT,path.clone(),json!({"revision":revision,"name":"Canonical credit","definition":{"kind":"smart","rules":canonical}})).await.unwrap().status(),204);
        let value=call(Method::GET,path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(value["items"].as_array().unwrap().len(),1);assert_eq!(value["items"][0]["title"],"Alpha Song");
        tokio::fs::remove_file(music.join("alpha.flac")).await.unwrap();
        jobs::scan_library(&state,library).await.unwrap();
        let missing=call(Method::GET,path,Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert!(missing["items"].as_array().unwrap().is_empty());
        assert_eq!(missing["revision"],revision+1);
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and a seeded 10,001-track catalog"]
async fn large_smart_playlists_report_the_limit_and_recover_after_narrowing() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let mut state = media_server::connect(config, true).await.unwrap();
    state.licence = std::sync::Arc::new(licence::plus(&state.config.licence_directory()));
    let (state, origin, task) = server::serve(state).await;
    let result = std::panic::AssertUnwindSafe(async {
        let owner=auth::insert_account(&state,AccountInput{name:None,child:false,birth_year:None,rating_offset:0,username:"bounded-playlist".into(),password:security::token(),admin:true,adult:true}).await.unwrap();
        let profile:Uuid=sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1").bind(owner).fetch_one(&state.db).await.unwrap();
        let (token,_)=auth::new_session(&state,owner,profile,"Bounded playlist",false).await.unwrap();
        let library=Uuid::new_v4();
        sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Bulk music') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'music',$2,'music',$2 FROM library").bind(library).bind(root.path().to_str().unwrap()).execute(&state.db).await.unwrap();
        sqlx::query("WITH created AS (INSERT INTO items(id,library_id,kind,title,sort_title) SELECT gen_random_uuid(),$1,'music','Bulk '||lpad(n::text,5,'0'),'Bulk '||lpad(n::text,5,'0') FROM generate_series(0,10000) n RETURNING id) INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe) SELECT gen_random_uuid(),id,$2||'/'||id::text||'.flac',1,repeat('a',64),repeat('a',64),'{}'::jsonb FROM created")
            .bind(library).bind(root.path().to_str().unwrap()).execute(&state.db).await.unwrap();
        let client=Client::new();
        let call=|method:Method,path:String,body:Value|client.request(method,format!("{origin}{path}")).bearer_auth(&token).json(&body).send();
        let rules=json!({"mode":"all","conditions":[{"field":"title","contains":"Bulk"}]});
        let response=call(Method::POST,"/api/v1/music/playlists".into(),json!({"name":"Bounded","definition":{"kind":"smart","rules":rules}})).await.unwrap();
        assert_eq!(response.status(),200);
        let id=response.json::<Value>().await.unwrap()["id"].as_str().unwrap().to_owned();
        let path=format!("/api/v1/music/playlists/{id}");
        let full=call(Method::GET,path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(full["has_more"],true);assert_eq!(full["items"].as_array().unwrap().len(),10000);
        assert_eq!(full["items"][0]["title"],"Bulk 00000");assert_eq!(full["items"][9999]["title"],"Bulk 09999");
        sqlx::query("UPDATE media_files SET available=false WHERE item_id IN (SELECT id FROM items WHERE library_id=$1 AND title='Bulk 10000')").bind(library).execute(&state.db).await.unwrap();
        let exact=call(Method::GET,path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(exact["has_more"],false);assert_eq!(exact["items"].as_array().unwrap().len(),10000);assert_eq!(exact["revision"],1);
        let narrowed=json!({"mode":"all","conditions":[{"field":"title","contains":"Bulk 00007"}]});
        assert_eq!(call(Method::PUT,path.clone(),json!({"revision":1,"name":"Narrowed","definition":{"kind":"smart","rules":narrowed}})).await.unwrap().status(),204);
        let current=call(Method::GET,path.clone(),Value::Null).await.unwrap().json::<Value>().await.unwrap();
        assert_eq!(current["items"].as_array().unwrap().len(),1);assert_eq!(current["items"][0]["title"],"Bulk 00007");assert_eq!(current["has_more"],false);
        assert_eq!(call(Method::DELETE,format!("{path}?revision=2"),Value::Null).await.unwrap().status(),204);
    }).catch_unwind().await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn smart_playlists_show_upgrade_without_plus_and_keep_their_rules() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let mut state = media_server::connect(config, true).await.unwrap();
    let licence_directory = state.config.licence_directory();
    state.licence = std::sync::Arc::new(licence::plus(&licence_directory));
    let (state, origin, task) = server::serve(state).await;
    let result = std::panic::AssertUnwindSafe(async {
        let owner = auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: "plan-owner".into(),
                password: security::token(),
                admin: true,
                adult: true,
            },
        )
        .await
        .unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(owner)
            .fetch_one(&state.db)
            .await
            .unwrap();
        let (token, _) = auth::new_session(&state, owner, profile, "Plan owner", false)
            .await
            .unwrap();
        let client = Client::new();
        let call = |method: Method, path: String, body: Value| {
            client
                .request(method, format!("{origin}{path}"))
                .bearer_auth(&token)
                .json(&body)
                .send()
        };
        let rules = json!({"mode":"all","conditions":[{"field":"favorite"}]});
        let response = call(
            Method::POST,
            "/api/v1/music/playlists".into(),
            json!({"name":"Favorites","definition":{"kind":"smart","rules":rules}}),
        )
        .await
        .unwrap();
        assert_eq!(response.status(), 200);
        let id = response.json::<Value>().await.unwrap()["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let path = format!("/api/v1/music/playlists/{id}");
        assert_eq!(
            call(Method::GET, "/api/v1/plan".into(), Value::Null)
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap()["plan"],
            "plus"
        );
        let stored = std::fs::read(licence_directory.join("pureportal-licence.json")).unwrap();
        let mut free: Value = serde_json::from_slice(&stored).unwrap();
        free["token"] = Value::Null;
        std::fs::write(
            licence_directory.join("pureportal-licence.json"),
            free.to_string(),
        )
        .unwrap();
        assert_eq!(
            call(Method::GET, "/api/v1/plan".into(), Value::Null)
                .await
                .unwrap()
                .json::<Value>()
                .await
                .unwrap()["plan"],
            "free"
        );
        let locked = call(Method::GET, path.clone(), Value::Null).await.unwrap();
        assert_eq!(locked.status(), 403);
        assert_eq!(
            locked.json::<Value>().await.unwrap()["error"],
            "entitlement_required"
        );
        let created = call(
            Method::POST,
            "/api/v1/music/playlists".into(),
            json!({"name":"Another","definition":{"kind":"smart","rules":rules}}),
        )
        .await
        .unwrap();
        assert_eq!(created.status(), 403);
        let manual = call(
            Method::POST,
            "/api/v1/music/playlists".into(),
            json!({"name":"Manual","definition":{"kind":"manual","items":[]}}),
        )
        .await
        .unwrap();
        assert_eq!(manual.status(), 200);
        let listed = call(Method::GET, "/api/v1/music/playlists".into(), Value::Null)
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        assert!(
            listed["items"]
                .as_array()
                .unwrap()
                .iter()
                .any(|playlist| playlist["id"] == id.as_str() && playlist["kind"] == "smart")
        );
        std::fs::write(licence_directory.join("pureportal-licence.json"), &stored).unwrap();
        let restored = call(Method::GET, path.clone(), Value::Null)
            .await
            .unwrap()
            .json::<Value>()
            .await
            .unwrap();
        assert_eq!(restored["rules"], rules);
        assert_eq!(restored["revision"], 1);
    })
    .catch_unwind()
    .await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    if let Err(error) = result {
        std::panic::resume_unwind(error);
    }
}
