#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "support/server.rs"]
mod server;

use axum::{
    Json,
    extract::{Query, State},
    http::header,
    response::IntoResponse,
    routing::{get, post},
};
use futures_util::FutureExt;
use media_server::{
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};
use tokio::sync::{Notify, RwLock};
use uuid::Uuid;

#[derive(Clone, Default)]
struct Provider {
    mode: Arc<RwLock<String>>,
    searches: Arc<AtomicUsize>,
    grabs: Arc<AtomicUsize>,
    posts: Arc<AtomicUsize>,
    entered: Arc<Notify>,
    resume: Arc<Notify>,
}

async fn indexer(
    State(provider): State<Provider>,
    Query(query): Query<HashMap<String, String>>,
) -> axum::response::Response {
    assert_eq!(query["apikey"], "test-indexer-key");
    let mode = provider.mode.read().await.clone();
    let body=match query["t"].as_str() {
        "caps"=>"<caps><limits max='100' default='50'/><searching><movie-search available='yes' supportedParams='q,imdbid'/><tv-search available='yes' supportedParams='q,imdbid,season,ep'/></searching><categories><category id='2000' name='Movies'/><category id='5000' name='TV'/></categories></caps>".to_owned(),
        "movie" | "tvsearch"=>{
            provider.searches.fetch_add(1,Ordering::SeqCst);
            let offset:u32=query["offset"].parse().unwrap();
            assert_eq!(query["limit"],"100");
            if matches!(mode.as_str(),"late-best"|"late-tie"|"changing-total"|"overlap"|"repeated-page") {
                let total=if mode=="changing-total"&&offset>0 {6}else{5};
                let rows=(offset..(offset+2).min(total)).map(|position|{
                    let id=if position==4 {"one".to_owned()}else if mode=="overlap"&&position==2 {"page-0".to_owned()}else if mode=="repeated-page"&&offset>0 {format!("page-{}",position-offset)}else {format!("page-{position}")};
                    let preferred=if position==4 || mode=="late-tie"&&position==3 {"<n:attr name='team' value='TEAM'/>"}else{""};
                    format!("<item><title>Automatic.Movie.1080p-TEAM</title><guid>{id}</guid><n:attr name='size' value='1024'/><n:attr name='category' value='2000'/><n:attr name='imdbid' value='tt0012345'/>{preferred}</item>")
                }).collect::<String>();
                return ([(header::CONTENT_TYPE,"application/xml")],format!("<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='{offset}' total='{total}'/>{rows}</channel></rss>")).into_response();
            }
            if mode=="truncated"&&offset>0 {
                return ([(header::CONTENT_TYPE,"application/xml")],format!("<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='{offset}' total='2'/></channel></rss>")).into_response();
            }
            if mode=="role-during-search" {provider.entered.notify_one();provider.resume.notified().await;}
            assert_eq!(query["imdbid"],"0012345");
            let attr=match mode.as_str(){"missing"=>"","mismatch"=>"<n:attr name='imdbid' value='tt9999999'/>",_=>"<n:attr name='imdbid' value='tt0012345'/>"};
            let category=if query["t"]=="tvsearch" {5000}else{2000};
            let episode=if category==5000 {"<n:attr name='season' value='1'/><n:attr name='episode' value='2'/>"}else{""};
            let release=|id:&str|format!("<item><title>Automatic.Movie.1080p-TEAM</title><guid>{id}</guid><n:attr name='size' value='1024'/><n:attr name='category' value='{category}'/>{attr}{episode}</item>");
            let rows=if mode=="tie"{format!("{}{}",release("one"),release("two"))}else{release("one")};
            let total=if mode=="tie"||mode=="truncated"{2}else{1};
            format!("<rss xmlns:n='http://www.newznab.com/DTD/2010/feeds/attributes/'><channel><n:response offset='0' total='{total}'/>{rows}</channel></rss>")
        },
        "get"=>{
            if !matches!(mode.as_str(),"tie"|"late-tie"|"changing-total"|"overlap") {assert_eq!(query["id"],"one");}
            provider.grabs.fetch_add(1,Ordering::SeqCst);
            if mode=="paused"{provider.entered.notify_one();provider.resume.notified().await;}
            include_str!("fixtures/valid.nzb").to_owned()
        },
        _=>panic!("Unexpected indexer function"),
    };
    ([(header::CONTENT_TYPE, "application/xml")], body).into_response()
}

async fn downloader(State(provider): State<Provider>, body: String) -> axum::response::Response {
    assert!(
        body.contains("test-downloader-key")
            && body.contains("foxytail-")
            && body.contains("Synthetic")
    );
    provider.posts.fetch_add(1, Ordering::SeqCst);
    if *provider.mode.read().await == "lost-response" {
        return ([(header::CONTENT_TYPE, "application/json")], "{").into_response();
    }
    Json(json!({"status":true,"nzo_ids":[Uuid::new_v4()]})).into_response()
}

async fn run_kind(state: &media_server::AppState, kind: &str) {
    sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'").bind(kind).execute(&state.db).await.unwrap();
    assert!(
        job_dispatch::run_next(state).await.unwrap(),
        "No {kind} job ran"
    );
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled Newznab/SABnzbd HTTP boundaries"]
async fn automatic_selection_is_durable_reviewable_revocable_and_never_reposts_uncertain_downloads()
{
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("automatic_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    auth::insert_account(
        &state,
        AccountInput {
            name: None,
            child: false,
            username: "admin".into(),
            password: "Automatic acquisition password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles")
        .fetch_one(&state.db)
        .await
        .unwrap();
    let account: Uuid = sqlx::query_scalar("SELECT account_id FROM profiles WHERE id=$1")
        .bind(profile)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, _) = auth::new_session(&state, account, profile, "Automatic tests", false)
        .await
        .unwrap();
    let (state, origin, api) = server::serve(state).await;
    let provider = Provider::default();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let provider_origin = format!("http://{}", listener.local_addr().unwrap());
    let router = axum::Router::new()
        .route("/indexer/api", get(indexer))
        .route("/downloader/api", post(downloader))
        .with_state(provider.clone());
    let boundary = tokio::spawn(async move {
        axum::serve(listener, router).await.unwrap();
    });
    let outcome=std::panic::AssertUnwindSafe(async {
        let client=Client::builder().timeout(Duration::from_secs(15)).build().unwrap();
        let call=|method,path:String,body:Value|client.request(method,format!("{origin}/api/v1{path}")).bearer_auth(&token).json(&body).send();
        let created:Value=call(Method::POST,"/integrations".into(),json!({"kind":"newznab","name":"Automatic indexer","base_url":format!("{provider_origin}/indexer"),"secret":"test-indexer-key"})).await.unwrap().json().await.unwrap();let indexer=created["id"].as_str().unwrap();
        let incoming=directory.path().join("incoming");let root=directory.path().join("movies");tokio::fs::create_dir_all(&incoming).await.unwrap();tokio::fs::create_dir_all(&root).await.unwrap();
        let created:Value=call(Method::POST,"/integrations".into(),json!({"kind":"sabnzbd","name":"Automatic downloader","base_url":format!("{provider_origin}/downloader"),"secret":"test-downloader-key","options":{"download_path":{"remote_root":"/downloads","local_root":incoming}}})).await.unwrap().json().await.unwrap();let downloader=created["id"].as_str().unwrap();
        let library:Value=call(Method::POST,"/libraries".into(),json!({"name":"Automatic movies","managed":true,"folders":[{"kind":"movie","path":root}]})).await.unwrap().json().await.unwrap();
        sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
        let series_root=directory.path().join("series");tokio::fs::create_dir_all(&series_root).await.unwrap();
        let series_library:Value=call(Method::POST,"/libraries".into(),json!({"name":"Automatic series","managed":true,"folders":[{"kind":"series","path":series_root}]})).await.unwrap().json().await.unwrap();
        sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
        let catalog_file=root.join("existing.mp4");
        assert!(tokio::process::Command::new(&state.config.ffmpeg).args(["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","testsrc2=size=160x90:rate=10:duration=0.2","-c:v","libx264","-threads","1"]).arg(&catalog_file).status().await.unwrap().success());
        tokio::fs::write(root.join("existing.nfo"),"<movie><title>Automatic Movie</title><uniqueid type='tmdb'>12345</uniqueid><uniqueid type='imdb'>tt0012345</uniqueid></movie>").await.unwrap();
        let catalog_library=library["id"].as_str().unwrap().parse::<Uuid>().unwrap();
        jobs::scan_library(&state,catalog_library).await.unwrap();
        sqlx::query("UPDATE media_files SET available=false").execute(&state.db).await.unwrap();
        sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
        for mode in ["late-best","late-tie","changing-total","overlap","repeated-page","role-before-search","role-during-search","coverage-before-get","coverage-during-get","coverage-before-post","future-tv","tie","missing","mismatch","truncated","disable-queued","revoke-during-get","disable-staged","generation","role","target","configuration","expired-lease","lost-response","normal"] {
            eprintln!("Automatic acquisition case: {mode}");
            *provider.mode.write().await=mode.into();
            let before=provider.posts.load(Ordering::SeqCst);let grabs=provider.grabs.load(Ordering::SeqCst);
            let request=Uuid::new_v4();
            let mut source=json!({"provider":"tmdb","reference":{"entity":"movie","id":"12345","locale":"en-US"},"fields":{"title":"Automatic Movie"},"external_ids":{"imdb:movie":{"entity":"movie","id":"tt0012345"}},"fetched_at":chrono::Utc::now(),"attribution":"TMDB"});
            let television=mode=="future-tv";
            if television {source["reference"]["entity"]=json!("tv");source["external_ids"]=json!({"imdb:tv":{"id":"tt0012345"}});}
            sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status,source_metadata) VALUES($1,$2,$3,'Automatic Movie','monitoring',$4)").bind(request).bind(profile).bind(if television {"series"}else{"movie"}).bind(source).execute(&state.db).await.unwrap();
            if television {sqlx::query("INSERT INTO request_episodes(request_id,season,episode,air_date) VALUES($1,1,2,CURRENT_DATE+1)").bind(request).execute(&state.db).await.unwrap();}
            let destination=if television{&series_library}else{&library};
            let path=format!("/requests/{request}/search-monitor");
            let input=json!({"generation":null,"indexer_id":indexer,"policy":{"format":"video1080p","preferred_groups":["TEAM"]},"enabled":true,"interval_seconds":300,"automatic":{"downloader_id":downloader,"library_id":destination["id"],"category":"movies"}});
            let response=call(Method::PUT,path.clone(),input.clone()).await.unwrap();assert_eq!(response.status(),200,"{mode}: {}",response.text().await.unwrap());
            let response=call(Method::PUT,path.clone(),input.clone()).await.unwrap();assert_eq!(response.status(),409,"stale overwrite: {mode}");
            let original_generation:Uuid=sqlx::query_scalar("SELECT generation FROM request_search_monitors WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();
            if mode=="role-before-search" {sqlx::query("UPDATE accounts SET admin=false WHERE id=$1").bind(account).execute(&state.db).await.unwrap();}
            if mode=="role-during-search" {
                sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind='release_search' THEN now() ELSE now()+interval '1 day' END WHERE state='queued'").execute(&state.db).await.unwrap();
                let worker_state=state.clone();let worker=tokio::spawn(async move{job_dispatch::run_next(&worker_state).await.unwrap()});
                tokio::time::timeout(Duration::from_secs(15),provider.entered.notified()).await.unwrap();
                sqlx::query("UPDATE accounts SET admin=false WHERE id=$1").bind(account).execute(&state.db).await.unwrap();
                provider.resume.notify_one();assert!(worker.await.unwrap());
            } else {run_kind(&state,"release_search").await;}
            if matches!(mode,"late-best"|"late-tie"|"changing-total"|"overlap"|"repeated-page"|"truncated") {
                assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM automatic_acquisitions WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap(),0,"An incomplete page must not select a release");
                let resumed=media_server::connect((*state.config).clone(),false).await.unwrap();
                for _ in 0..4 {
                    let active:Option<Uuid>=sqlx::query_scalar("SELECT active_search_id FROM request_search_monitors WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();
                    if active.is_none() {break;}
                    sqlx::query("UPDATE request_search_monitors SET next_search_at=now() WHERE request_id=$1").bind(request).execute(&state.db).await.unwrap();
                    run_kind(&resumed,"release_search").await;
                }
                resumed.db.close().await;
                assert!(sqlx::query_scalar::<_,Option<Uuid>>("SELECT active_search_id FROM request_search_monitors WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap().is_none());
            }
            let count:i64=sqlx::query_scalar("SELECT count(*) FROM automatic_acquisitions WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();
            if matches!(mode,"role-before-search"|"role-during-search") {
                assert_eq!(count,0,"{mode}");
                let current:(bool,Uuid,Option<String>)=sqlx::query_as("SELECT enabled,generation,last_error FROM request_search_monitors WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();
                assert!(!current.0,"{mode}");assert_ne!(current.1,original_generation);assert_eq!(current.2.as_deref(),Some("monitor_authorization_required"));
                sqlx::query("UPDATE accounts SET admin=true WHERE id=$1").bind(account).execute(&state.db).await.unwrap();
                assert_eq!(provider.grabs.load(Ordering::SeqCst),grabs);
            } else if matches!(mode,"future-tv"|"missing"|"mismatch"|"truncated"|"repeated-page") {
                assert_eq!(count,0,"{mode}");
                let error:Option<String>=sqlx::query_scalar("SELECT last_error FROM request_search_monitors WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();
                assert_eq!(error.as_deref(),match mode{"missing"=>Some("automatic_identity_review"),"truncated"|"repeated-page"=>Some("indexer_pagination_stalled"),_=>None},"{mode}");
                assert_eq!(provider.grabs.load(Ordering::SeqCst),grabs);
            } else {
                assert_eq!(count,1,"{mode}");
                if mode=="coverage-before-get" {
                    sqlx::query("UPDATE media_files SET available=true").execute(&state.db).await.unwrap();
                    run_kind(&state,"automatic_acquire").await;
                    assert_eq!(provider.grabs.load(Ordering::SeqCst),grabs);
                    assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM requests WHERE id=$1").bind(request).fetch_one(&state.db).await.unwrap(),"available");
                } else if mode=="disable-queued" {
                    assert_eq!(call(Method::DELETE,format!("/requests/{request}/automatic-acquisition"),Value::Null).await.unwrap().status(),204);
                    run_kind(&state,"automatic_acquire").await;
                    assert_eq!(provider.grabs.load(Ordering::SeqCst),grabs);
                } else if matches!(mode,"revoke-during-get"|"coverage-during-get") {
                    *provider.mode.write().await="paused".into();
                    sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind='automatic_acquire' THEN now() ELSE now()+interval '1 day' END WHERE state='queued'").execute(&state.db).await.unwrap();
                    let worker_state=state.clone();let worker=tokio::spawn(async move{job_dispatch::run_next(&worker_state).await.unwrap()});
                    tokio::time::timeout(Duration::from_secs(15),provider.entered.notified()).await.unwrap();
                    if mode=="coverage-during-get" {sqlx::query("UPDATE media_files SET available=true").execute(&state.db).await.unwrap();} else {assert_eq!(call(Method::DELETE,format!("/requests/{request}/automatic-acquisition"),Value::Null).await.unwrap().status(),204);}
                    provider.resume.notify_one();assert!(worker.await.unwrap());
                    assert_eq!(provider.posts.load(Ordering::SeqCst),before);
                    assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM acquisitions WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap(),0);
                    if mode=="coverage-during-get" {assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM requests WHERE id=$1").bind(request).fetch_one(&state.db).await.unwrap(),"available");}
                } else {
                    if mode=="expired-lease" {
                        sqlx::query("UPDATE jobs SET state='running',lease_owner=$2,lease_until=now()-interval '1 second',attempts=5,reschedule_requested=true WHERE idempotency_key=$1").bind(format!("release_search:{request}")).bind(Uuid::new_v4()).execute(&state.db).await.unwrap();
                        run_kind(&state,"release_search").await;
                        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM automatic_acquisitions WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap(),1);
                    }
                    if mode=="normal" {sqlx::query("DELETE FROM sessions").execute(&state.db).await.unwrap();}
                    run_kind(&state,"automatic_acquire").await;
                    assert_eq!(sqlx::query_scalar::<_,String>("SELECT state FROM automatic_acquisitions WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap(),"staged","{mode}");
                    let (session,automatic):(Option<Uuid>,Option<Uuid>)=sqlx::query_as("SELECT s.session_id,s.automatic_id FROM download_submissions s JOIN acquisitions a ON a.id=s.acquisition_id WHERE a.request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();assert!(session.is_none()&&automatic.is_some());
                    match mode {
                        "coverage-before-post"=>{sqlx::query("UPDATE media_files SET available=true").execute(&state.db).await.unwrap();},
                        "disable-staged"=>{assert_eq!(call(Method::DELETE,format!("/requests/{request}/automatic-acquisition"),Value::Null).await.unwrap().status(),204);},
                        "generation"=>{sqlx::query("UPDATE request_search_monitors SET generation=$2 WHERE request_id=$1").bind(request).bind(Uuid::new_v4()).execute(&state.db).await.unwrap();},
                        "role"=>{sqlx::query("UPDATE accounts SET admin=false WHERE id=$1").bind(account).execute(&state.db).await.unwrap();},
                        "target"=>{sqlx::query("UPDATE libraries SET available=false WHERE id=$1").bind(library["id"].as_str().unwrap().parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();},
                        "configuration"=>{sqlx::query("UPDATE integrations SET options=options||'{\"revision\":1}'::jsonb WHERE id=$1").bind(downloader.parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();},
                        _=>{},
                    }
                    run_kind(&state,"download_submit").await;
                    if mode=="coverage-before-post" {assert_eq!(sqlx::query_scalar::<_,String>("SELECT status FROM requests WHERE id=$1").bind(request).fetch_one(&state.db).await.unwrap(),"available");}
                    let allowed=matches!(mode,"normal"|"lost-response"|"expired-lease"|"late-best"|"tie"|"late-tie"|"changing-total"|"overlap");assert_eq!(provider.posts.load(Ordering::SeqCst),before+usize::from(allowed),"{mode}");
                    if allowed {
                        assert_eq!(sqlx::query_scalar::<_,String>("SELECT state FROM automatic_acquisitions WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap(),"dispatched");
                        let status:String=sqlx::query_scalar("SELECT status FROM acquisitions WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap();assert_eq!(status,if mode=="lost-response"{"submission_unknown"}else{"submitted"});
                        if mode=="expired-lease" {sqlx::query("UPDATE acquisitions SET status='imported' WHERE request_id=$1").bind(request).execute(&state.db).await.unwrap();}
                        sqlx::query("UPDATE requests SET status='monitoring' WHERE id=$1").bind(request).execute(&state.db).await.unwrap();
                        sqlx::query("UPDATE request_search_monitors SET next_search_at=now() WHERE request_id=$1").bind(request).execute(&state.db).await.unwrap();
                        jobs::enqueue(&state,"release_search",json!({"request_id":request}),format!("release_search:{request}")).await.unwrap();run_kind(&state,"release_search").await;
                        assert_eq!(provider.posts.load(Ordering::SeqCst),before+1);assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM automatic_acquisitions WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap(),1);
                        if mode=="expired-lease" {assert_eq!(sqlx::query_scalar::<_,Option<String>>("SELECT last_error FROM request_search_monitors WHERE request_id=$1").bind(request).fetch_one(&state.db).await.unwrap().as_deref(),Some("automatic_release_already_submitted"));}
                    }
                    sqlx::query("UPDATE accounts SET admin=true WHERE id=$1").bind(account).execute(&state.db).await.unwrap();
                    sqlx::query("UPDATE libraries SET available=true WHERE id=$1").bind(library["id"].as_str().unwrap().parse::<Uuid>().unwrap()).execute(&state.db).await.unwrap();
                }
            }
            sqlx::query("UPDATE request_search_monitors SET enabled=false WHERE request_id=$1").bind(request).execute(&state.db).await.unwrap();
            sqlx::query("UPDATE media_files SET available=false").execute(&state.db).await.unwrap();
            sqlx::query("UPDATE jobs SET state='done'").execute(&state.db).await.unwrap();
            if mode=="normal"{break;}
        }
    }).catch_unwind().await;
    provider.resume.notify_waiters();
    boundary.abort();
    drop(api);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
