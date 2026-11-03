#[path = "support/job_dispatch.rs"]
mod job_dispatch;

#[path = "release_pagination/retention.rs"]
mod retention;
#[path = "support/server.rs"]
mod server;
#[path = "release_pagination/support.rs"]
mod support;

use reqwest::Method;
use serde_json::Value;
use std::{collections::HashSet, time::Duration};
use uuid::Uuid;

fn query(search: &str, cursor: Option<&str>) -> String {
    let mut query = url::form_urlencoded::Serializer::new(String::new());
    query
        .append_pair("search_id", search)
        .append_pair("limit", "50");
    if let Some(cursor) = cursor {
        query.append_pair("cursor", cursor);
    }
    format!("?{}", query.finish())
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis with a controlled paginated Newznab boundary"]
async fn all_provider_and_stored_pages_are_reachable_with_stable_bounded_navigation() {
    support::run(|fixture|async move {
        let first=fixture.search().await;
        assert_eq!(first["state"],"ready","{first}");
        let search=first["result"]["search"]["id"].as_str().unwrap();
        let mut offset=first["result"]["search"]["next_offset"].as_u64();
        while let Some(value)=offset {
            let result=fixture.operation(fixture.next(search,value as u32).await).await;
            assert_eq!(result["state"],"ready","{result}");
            assert!(result["result"]["search"]["candidates"].as_array().unwrap().len()<=100);
            offset=result["result"]["search"]["next_offset"].as_u64();
            assert_eq!(fixture.next(search,value as u32).await.status(),409);
        }
        assert_eq!(*fixture.provider.offsets.lock().await,vec![0,100,200,300,400,500,600]);
        let mut original:HashSet<Uuid>=sqlx::query_scalar("SELECT c.id FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.id=$1")
            .bind(search.parse::<Uuid>().unwrap()).fetch_all(&fixture.state.db).await.unwrap().into_iter().collect();
        assert_eq!(original.len(),607);
        let pending=Uuid::new_v4();
        let committed=Uuid::new_v4();
        let mut held=fixture.state.db.begin().await.unwrap();
        sqlx::query("INSERT INTO release_candidates(id,search_id,guid,release,assessment) SELECT $1,search_id,'committed-after-snapshot',release,assessment FROM release_candidates WHERE search_id=$2 LIMIT 1")
            .bind(pending).bind(search.parse::<Uuid>().unwrap()).execute(&mut *held).await.unwrap();
        sqlx::query("INSERT INTO release_candidates(id,search_id,guid,release,assessment) SELECT $1,search_id,'committed-before-snapshot',release,assessment FROM release_candidates WHERE search_id=$2 LIMIT 1")
            .bind(committed).bind(search.parse::<Uuid>().unwrap()).execute(&fixture.state.db).await.unwrap();
        original.insert(committed);
        let first=fixture.page(&query(search,None)).await;
        held.commit().await.unwrap();
        assert_eq!(first["items"].as_array().unwrap().len(),50);
        assert_eq!(first["search"]["loaded"],608);
        assert_eq!(first["search"]["total"],607);
        assert!(first["search"]["next_offset"].is_null());
        let deleted=first["items"][49]["id"].as_str().unwrap().parse::<Uuid>().unwrap();
        sqlx::query("DELETE FROM release_candidates WHERE id=$1").bind(deleted).execute(&fixture.state.db).await.unwrap();
        let inserted=Uuid::new_v4();
        sqlx::query("INSERT INTO release_candidates(id,search_id,guid,release,assessment) SELECT $1,search_id,'arrived-after-snapshot',release,assessment FROM release_candidates WHERE search_id=$2 LIMIT 1")
            .bind(inserted).bind(search.parse::<Uuid>().unwrap()).execute(&fixture.state.db).await.unwrap();
        let mut page=first.clone();
        let mut seen=HashSet::new();
        let mut previous:Option<(bool,i64,Uuid)>=None;
        loop {
            for row in page["items"].as_array().unwrap() {
                let id=row["id"].as_str().unwrap().parse::<Uuid>().unwrap();
                assert!(seen.insert(id),"Repeated release {id}");
                assert!(original.contains(&id),"A later insertion changed the traversal");
                let order=(row["assessment"]["eligible"].as_bool().unwrap(),row["assessment"]["score"].as_i64().unwrap(),id);
                if let Some(last)=previous { assert!(last>order,"Release ranking changed across pages"); }
                previous=Some(order);
            }
            let Some(cursor)=page["next_cursor"].as_str() else {break;};
            page=fixture.page(&query(search,Some(cursor))).await;
            assert!(page["items"].as_array().unwrap().len()<=50);
        }
        assert_eq!(seen,original);
        let back=fixture.page(&query(search,first["cursor"].as_str())).await;
        assert!(!back["items"].as_array().unwrap().iter().any(|row|row["id"]==inserted.to_string()));
        let mut fresh=fixture.page(&query(search,None)).await;
        let mut found=false;
        loop {
            found|=fresh["items"].as_array().unwrap().iter().any(|row|row["id"]==inserted.to_string());
            let Some(cursor)=fresh["next_cursor"].as_str() else {break;};
            fresh=fixture.page(&query(search,Some(cursor))).await;
        }
        assert!(found);
    }).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis with isolated session and request scopes"]
async fn release_cursors_and_continuations_recheck_session_permissions_request_and_configuration() {
    support::run(|fixture|async move {
        let result=fixture.search().await;
        let search=result["result"]["search"]["id"].as_str().unwrap();
        let page=fixture.page(&query(search,None)).await;
        let cursor=page["next_cursor"].as_str().unwrap();
        let path=format!("/api/v1/requests/{}/releases{}",fixture.request,query(search,Some(cursor)));
        assert_eq!(fixture.client.get(format!("{}{path}",fixture.origin)).bearer_auth(&fixture.second).send().await.unwrap().status(),400);
        for suffix in ["?limit=0".to_owned(),"?limit=101".to_owned(),query(&Uuid::new_v4().to_string(),Some(cursor)),query(search,Some("tampered")),"?unknown=value".to_owned()] {
            assert_eq!(fixture.call(Method::GET,&format!("/requests/{}/releases{suffix}",fixture.request),Value::Null).await.status(),400);
        }
        sqlx::query("UPDATE profiles SET permissions_version=gen_random_uuid() WHERE id=$1").bind(fixture.profile).execute(&fixture.state.db).await.unwrap();
        assert_eq!(fixture.call(Method::GET,path.trim_start_matches("/api/v1"),Value::Null).await.status(),400);
        let other=Uuid::new_v4();
        sqlx::query("INSERT INTO requests(id,profile_id,kind,title,status) VALUES($1,$2,'music','Other album','monitoring')").bind(other).bind(fixture.profile).execute(&fixture.state.db).await.unwrap();
        assert_eq!(fixture.call(Method::GET,&format!("/requests/{other}/releases{}",query(search,Some(cursor))),Value::Null).await.status(),400);
        sqlx::query("UPDATE requests SET title='Changed album' WHERE id=$1").bind(fixture.request).execute(&fixture.state.db).await.unwrap();
        assert_eq!(fixture.next(search,100).await.status(),409);
        sqlx::query("UPDATE requests SET title='Paged album' WHERE id=$1").bind(fixture.request).execute(&fixture.state.db).await.unwrap();
        sqlx::query("UPDATE integrations SET options=options||'{\"revision\":1}'::jsonb WHERE id=$1").bind(fixture.indexer).execute(&fixture.state.db).await.unwrap();
        assert_eq!(fixture.next(search,100).await.status(),409);
        sqlx::query("UPDATE release_searches SET created_at=clock_timestamp()-interval '25 hours' WHERE id=$1").bind(search.parse::<Uuid>().unwrap()).execute(&fixture.state.db).await.unwrap();
        assert!(fixture.page(&query(search,None)).await["search"]["next_offset"].is_null());
        assert_eq!(fixture.next(search,100).await.status(),409);
        sqlx::query("UPDATE requests SET protected=true WHERE id=$1").bind(fixture.request).execute(&fixture.state.db).await.unwrap();
        assert_eq!(fixture.call(Method::GET,&format!("/requests/{}/releases",fixture.request),Value::Null).await.status(),404);
    }).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and controlled queued and in-flight provider work"]
async fn continuation_publication_is_atomic_cancelable_and_rejects_wrong_offsets() {
    support::run(|fixture|async move {
        let result=fixture.search().await;
        let search=result["result"]["search"]["id"].as_str().unwrap();
        let a=fixture.next(search,100).await;
        let b=fixture.next(search,100).await;
        assert_eq!(b.status(),202);
        let b:Value=b.json().await.unwrap();
        let a=fixture.operation(a).await;
        assert_eq!(a["state"],"ready","{a}");
        fixture.work(b["id"].as_str().unwrap()).await;
        let b:Value=fixture.call(Method::GET,&format!("/provider-operations/{}",b["id"].as_str().unwrap()),Value::Null).await.json().await.unwrap();
        assert_eq!(b["state"],"failed","{b}");
        assert_eq!(b["error_code"],"release_search_changed");
        assert_eq!(*fixture.provider.offsets.lock().await,vec![0,100]);
        *fixture.provider.mode.write().await="wrong-offset".into();
        let wrong=fixture.operation(fixture.next(search,200).await).await;
        assert_eq!(wrong["state"],"failed","{wrong}");
        assert_eq!(wrong["error_code"],"invalid_indexer_response");
        assert_eq!(fixture.page(&query(search,None)).await["search"]["loaded"],200);
        *fixture.provider.mode.write().await="paused".into();
        let started:Value=fixture.next(search,200).await.json().await.unwrap();
        let operation=started["id"].as_str().unwrap();
        sqlx::query("UPDATE jobs SET available_at=CASE WHEN payload->>'operation_id'=$1 THEN now() ELSE now()+interval '1 day' END WHERE state='queued'").bind(operation).execute(&fixture.state.db).await.unwrap();
        let state=fixture.state.clone();
        let worker=tokio::spawn(async move {job_dispatch::run_next(&state).await.unwrap()});
        tokio::time::timeout(Duration::from_secs(15),fixture.provider.entered.notified()).await.unwrap();
        assert_eq!(fixture.call(Method::DELETE,&format!("/provider-operations/{operation}"),Value::Null).await.status(),204);
        fixture.provider.resume.notify_one();
        assert!(worker.await.unwrap());
        let page=fixture.page(&query(search,None)).await;
        assert_eq!(page["search"]["loaded"],200);
        assert_eq!(page["search"]["next_offset"],200);
    }).await;
}
