use crate::job_dispatch;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    metadata::providers::{ContentScope, Reference, decode},
    security,
};
use reqwest::{Client, Method, Response};
use serde_json::{Value, json};
use std::{future::Future, time::Duration};
use uuid::Uuid;

pub(crate) struct Fixture {
    pub(crate) state: AppState,
    pub(crate) origin: String,
    pub(crate) client: Client,
    pub(crate) token: String,
    pub(crate) second: String,
    pub(crate) viewer: String,
    pub(crate) identity: auth::Identity,
    pub(crate) item: Uuid,
    pub(crate) library: Uuid,
    pub(crate) integration: Uuid,
}

impl Fixture {
    pub(crate) async fn call(
        &self,
        method: Method,
        route: &str,
        body: Value,
        token: &str,
    ) -> Response {
        self.client
            .request(method, format!("{}{route}", self.origin))
            .bearer_auth(token)
            .json(&body)
            .send()
            .await
            .unwrap()
    }
    pub(crate) async fn start(&self, refresh: bool) -> Uuid {
        let (route, body) = if refresh {
            (
                format!("/api/v1/items/{}/metadata/refresh", self.item),
                json!({"integration_id":self.integration,"reference":{"entity":"movie","id":"42","locale":"en"}}),
            )
        } else {
            (
                format!("/api/v1/integrations/{}/metadata", self.integration),
                json!({"entity":"movie","id":"42","locale":"en"}),
            )
        };
        let response = tokio::time::timeout(
            Duration::from_secs(5),
            self.call(Method::POST, &route, body, &self.token),
        )
        .await
        .unwrap();
        assert_eq!(response.status(), 202, "{}", response.text().await.unwrap());
        let started: Value = response.json().await.unwrap();
        started["id"].as_str().unwrap().parse().unwrap()
    }
    pub(crate) async fn operation(&self, id: Uuid) -> Value {
        let response = self
            .call(
                Method::GET,
                &format!("/api/v1/provider-operations/{id}"),
                Value::Null,
                &self.token,
            )
            .await;
        assert_eq!(response.status(), 200);
        response.json().await.unwrap()
    }
    pub(crate) async fn stored(&self, id: Uuid) -> Value {
        sqlx::query_scalar("SELECT jsonb_build_object('state',state,'result',result,'error_code',error_code,'execution_id',execution_id) FROM provider_operations WHERE id=$1")
            .bind(id).fetch_one(&self.state.db).await.unwrap()
    }
    pub(crate) async fn wait_blocked(&self) {
        tokio::time::timeout(Duration::from_secs(10),async {
            loop {
                let blocked:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM pg_locks k JOIN pg_class c ON c.oid=k.relation JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=$1 AND c.relname='provider_cache' AND NOT k.granted)")
                    .bind(&self.state.config.schema).fetch_one(&self.state.db).await.unwrap();
                if blocked {break;}
                tokio::time::sleep(Duration::from_millis(20)).await;
            }
        }).await.unwrap();
    }
    pub(crate) fn worker(&self) -> tokio::task::JoinHandle<bool> {
        let state = self.state.clone();
        tokio::spawn(async move {
            sqlx::query("UPDATE jobs SET available_at=clock_timestamp()+interval '1 day' WHERE state='queued' AND kind<>'provider_operation'")
                .execute(&state.db)
                .await
                .unwrap();
            job_dispatch::run_next(&state).await.unwrap()
        })
    }
}

pub(crate) async fn run_case<F, Fut>(case: F)
where
    F: FnOnce(Fixture) -> Fut,
    Fut: Future<Output = ()>,
{
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("metadata_operations_{}", Uuid::new_v4().simple());
    config.data_root = tokio::fs::canonicalize(root.path()).await.unwrap();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, server) = crate::server::serve(state).await;
    let mut identities = Vec::new();
    for (name, admin) in [("admin", true), ("viewer", false)] {
        let account = auth::insert_account(
            &state,
            AccountInput {
                name: None,
                child: false,
                birth_year: None,
                rating_offset: 0,
                username: name.into(),
                password: "Metadata operation tests".into(),
                adult: true,
                admin,
            },
        )
        .await
        .unwrap();
        let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
            .bind(account)
            .fetch_one(&state.db)
            .await
            .unwrap();
        identities.push(
            auth::new_session(&state, account, profile, name, false)
                .await
                .unwrap(),
        );
    }
    let (token, identity) = identities.remove(0);
    let (viewer, _) = identities.remove(0);
    let (second, _) = auth::new_session(
        &state,
        identity.account_id,
        identity.profile_id,
        "Other session",
        false,
    )
    .await
    .unwrap();
    let library = Uuid::new_v4();
    let item = Uuid::new_v4();
    let integration = Uuid::new_v4();
    sqlx::query("WITH library AS (INSERT INTO libraries(id,name) VALUES($1,'Metadata tests') RETURNING id) INSERT INTO library_folders(id,library_id,kind,path,section,root) SELECT gen_random_uuid(),id,'movie',$2,'movies/tv',$2 FROM library")
        .bind(library)
        .bind(root.path().to_str().unwrap())
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie','Original','original')").bind(item).bind(library).execute(&state.db).await.unwrap();
    let mut tx = state.db.begin().await.unwrap();
    media_server::metadata::apply_sources(
        &mut tx,
        item,
        vec![("file", Some(json!({"fields":{"title":"Original"}})))],
    )
    .await
    .unwrap();
    tx.commit().await.unwrap();
    sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,'tmdb','Operation fixture',$2,$3,$4)")
        .bind(integration).bind(format!("https://provider-{}.test",integration.simple()))
        .bind(security::encrypt("synthetic-provider-key",&state.config.master_key).unwrap())
        .bind(json!({"cache_ttl_seconds":3600})).execute(&state.db).await.unwrap();
    let configuration: media_server::integrations::Integration = sqlx::query_as(
        "SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE id=$1",
    )
    .bind(integration)
    .fetch_one(&state.db)
    .await
    .unwrap();
    let signature = configuration.configuration_signature();
    let patch = decode(
        "tmdb",
        &Reference {
            entity: "movie".into(),
            id: "42".into(),
            locale: "en".into(),
        },
        json!({"id":42,"adult":false,"title":"Provider film","overview":"Provider overview"}),
        ContentScope::General,
    )
    .unwrap();
    sqlx::query("INSERT INTO provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'movie','42','en',$2,now()+interval '1 hour',$3)")
        .bind(integration).bind(json!(patch)).bind(&signature).execute(&state.db).await.unwrap();
    let fixture = Fixture {
        state: state.clone(),
        origin,
        client: Client::builder()
            .timeout(Duration::from_secs(15))
            .build()
            .unwrap(),
        token,
        second,
        viewer,
        identity,
        item,
        library,
        integration,
    };
    let outcome = std::panic::AssertUnwindSafe(case(fixture))
        .catch_unwind()
        .await;
    drop(server);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
