use super::support::{Fixture, run_case};
use media_server::{
    integrations::Integration,
    metadata::{
        providers::{ContentScope, Reference, decode},
        transport,
    },
    security,
};
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

async fn configuration(fixture: &Fixture) -> Integration {
    sqlx::query_as("SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1")
        .bind(fixture.integration)
        .fetch_one(&fixture.state.db)
        .await
        .unwrap()
}

async fn begin(fixture: &Fixture, path: &str, body: Value) -> Uuid {
    let response = fixture.call(Method::POST, path, body, &fixture.token).await;
    assert_eq!(response.status(), 202, "{}", response.text().await.unwrap());
    response.json::<Value>().await.unwrap()["id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and permitted synthetic provider responses"]
async fn cache_hits_require_the_current_credentials_origin_and_options() {
    run_case(|fixture|async move {
        let movie=Reference{entity:"movie".into(),id:"42".into(),locale:"en".into()};
        let series=Reference{entity:"tv".into(),..movie.clone()};
        let source=decode("tmdb",&series,json!({"id":42,"adult":false,"name":"Cache series","seasons":[{"season_number":1}]}),ContentScope::General).unwrap();
        let query=security::digest(&json!(["movie","movie","Cache search","en",1]).to_string());
        for mode in ["metadata","search","scope"] {
            let previous=configuration(&fixture).await;
            let old=previous.configuration_signature();
            sqlx::query("UPDATE provider_cache SET configuration_signature=$1").bind(&old).execute(&fixture.state.db).await.unwrap();
            sqlx::query("INSERT INTO provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'tv','42','en',$2,now()+interval '1 hour',$3) ON CONFLICT(integration_id,entity,external_id,locale) DO UPDATE SET patch=excluded.patch,configuration_signature=excluded.configuration_signature")
                .bind(fixture.integration).bind(json!(source)).bind(&old).execute(&fixture.state.db).await.unwrap();
            sqlx::query("INSERT INTO provider_search_cache(integration_id,query_hash,results,expires_at,configuration_signature) VALUES($1,$2,$3,now()+interval '1 hour',$4) ON CONFLICT(integration_id,query_hash) DO UPDATE SET configuration_signature=excluded.configuration_signature")
                .bind(fixture.integration).bind(&query).bind(json!({"page":1,"next_page":null,"items":[]})).bind(&old).execute(&fixture.state.db).await.unwrap();
            sqlx::query("INSERT INTO provider_scope_cache(integration_id,entity,external_id,locale,scope,expires_at,configuration_signature) VALUES($1,'tv/42/season','1','en',$2,now()+interval '1 hour',$3) ON CONFLICT(integration_id,entity,external_id,locale) DO UPDATE SET configuration_signature=excluded.configuration_signature")
                .bind(fixture.integration).bind(json!([{"season":1,"episode":1,"provider_id":"4201","title":"First","air_date":null}])).bind(&old).execute(&fixture.state.db).await.unwrap();
            match mode {
                "metadata" => {sqlx::query("UPDATE integrations SET options=options||'{\"revision\":1}'::jsonb WHERE id=$1").bind(fixture.integration).execute(&fixture.state.db).await.unwrap();}
                "search" => {sqlx::query("UPDATE integrations SET encrypted_secret=$2 WHERE id=$1").bind(fixture.integration).bind(security::encrypt("changed-fixture-credential",&fixture.state.config.master_key).unwrap()).execute(&fixture.state.db).await.unwrap();}
                "scope" => {sqlx::query("UPDATE integrations SET base_url=$2 WHERE id=$1").bind(fixture.integration).bind(format!("https://changed-{}.test",fixture.integration.simple())).execute(&fixture.state.db).await.unwrap();}
                _=>unreachable!(),
            }
            let current=configuration(&fixture).await;
            let signature=current.configuration_signature();
            assert_ne!(signature,old);
            assert_eq!(transport::fetch(&fixture.state,&previous,&movie, ContentScope::General).await.unwrap_err().1,"provider_configuration_changed");
            if mode=="scope" {
                sqlx::query("UPDATE provider_cache SET configuration_signature=$2 WHERE integration_id=$1 AND entity='tv'").bind(fixture.integration).bind(&signature).execute(&fixture.state.db).await.unwrap();
            }
            let (path,body,table,result)=match mode {
                "metadata"=>(format!("/api/v1/integrations/{}/fetch-metadata",fixture.integration),json!(movie),"provider_cache","metadata"),
                "search"=>("/api/v1/title-searches".into(),json!({"integrationId":fixture.integration,"query":"Cache search","kind":"movie","locale":"en","page":1}),"provider_search_cache","search"),
                "scope"=>("/api/v1/requests/from-provider".into(),json!({"integrationId":fixture.integration,"kind":"series","reference":series,"scope":{"type":"season","season":1}}),"provider_scope_cache","request"),
                _=>unreachable!(),
            };
            if mode=="search" {tokio::time::sleep(std::time::Duration::from_millis(2200)).await;}
            let rejected=begin(&fixture,&path,body.clone()).await;
            assert!(fixture.worker().await.unwrap());
            let operation=fixture.operation(rejected).await;
            assert_eq!(operation["status"],"working","{mode}: {operation}");
            assert_eq!(operation["error"]["reason"],"provider_unavailable","{mode}: {operation}");
            assert!(operation["result"].is_null());
            assert_eq!(fixture.call(Method::DELETE,&format!("/api/v1/jobs/{rejected}"),Value::Null,&fixture.token).await.status(),204);
            sqlx::query("UPDATE jobs SET state='done' WHERE payload->>'operation_id'=$1").bind(rejected.to_string()).execute(&fixture.state.db).await.unwrap();
            let sql=format!("UPDATE {table} SET configuration_signature=$2 WHERE integration_id=$1");
            sqlx::query(sqlx::AssertSqlSafe(sql)).bind(fixture.integration).bind(&signature).execute(&fixture.state.db).await.unwrap();
            let accepted=begin(&fixture,&path,body).await;
            assert!(fixture.worker().await.unwrap());
            let operation=fixture.operation(accepted).await;
            assert_eq!(operation["status"],"completed","{mode}: {operation}");
            assert_eq!(operation["result"]["type"],result);
        }
        let active=configuration(&fixture).await;
        sqlx::query("UPDATE integrations SET enabled=false WHERE id=$1").bind(fixture.integration).execute(&fixture.state.db).await.unwrap();
        assert_eq!(transport::fetch(&fixture.state,&active,&movie, ContentScope::General).await.unwrap_err().1,"provider_disabled");
    }).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and persisted provider cache policy"]
async fn disabled_response_caching_ignores_previously_saved_entries() {
    run_case(|fixture| async move {
        sqlx::query(
            "UPDATE integrations SET options='{\"cache_ttl_seconds\":0}'::jsonb WHERE id=$1",
        )
        .bind(fixture.integration)
        .execute(&fixture.state.db)
        .await
        .unwrap();
        let current = configuration(&fixture).await;
        sqlx::query("UPDATE provider_cache SET configuration_signature=$1")
            .bind(current.configuration_signature())
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let reference = Reference {
            entity: "movie".into(),
            id: "42".into(),
            locale: "en".into(),
        };
        assert_eq!(
            transport::fetch(&fixture.state, &current, &reference, ContentScope::General)
                .await
                .unwrap_err()
                .1,
            "provider_unavailable"
        );
    })
    .await;
}
