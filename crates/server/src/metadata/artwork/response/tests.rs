use super::*;
use crate::config::Config;
use futures_util::FutureExt;
use serde_json::json;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and the live bundled TMDB API; starts no servers"]
async fn live_tmdb_configuration_is_cached_without_repeating_the_request() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("tmdb_live_cache_{}", Uuid::new_v4().simple());
    config.local_http = true;
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    let state = crate::connect(config, true).await.unwrap();
    let integration: Integration = sqlx::query_as(
        "SELECT id,kind,base_url,encrypted_secret,options FROM integrations WHERE kind='tmdb'",
    )
    .fetch_one(&state.db)
    .await
    .unwrap();
    let key = configuration_cache_key(&state, &integration);
    let outcome = std::panic::AssertUnwindSafe(async {
        let configuration =
            json_response(&state, &integration, Some("/3/configuration"), None, None)
                .await
                .unwrap();
        assert!(
            configuration["images"]["poster_sizes"]
                .as_array()
                .unwrap()
                .iter()
                .any(|size| size == "w500")
        );
        let mut redis = state.redis.clone();
        let cached: String = redis::cmd("GET")
            .arg(&key)
            .query_async(&mut redis)
            .await
            .unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&cached).unwrap(),
            configuration
        );
        let ttl: i64 = redis::cmd("TTL")
            .arg(&key)
            .query_async(&mut redis)
            .await
            .unwrap();
        assert!((1..=86400).contains(&ttl));
        let mut cached = configuration;
        cached["cache_probe"] = json!(true);
        redis::cmd("SET")
            .arg(&key)
            .arg(cached.to_string())
            .arg("KEEPTTL")
            .query_async::<String>(&mut redis)
            .await
            .unwrap();
        assert_eq!(
            json_response(&state, &integration, Some("/3/configuration"), None, None)
                .await
                .unwrap()["cache_probe"],
            true
        );
    })
    .catch_unwind()
    .await;
    redis::cmd("DEL")
        .arg(key)
        .query_async::<i64>(&mut state.redis.clone())
        .await
        .unwrap();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema; starts no servers"]
async fn tmdb_configuration_cache_obeys_expiry_and_integration_state() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("tmdb_cache_{}", Uuid::new_v4().simple());
    config.local_http = true;
    let schema = config.schema.clone();
    let root = tempfile::tempdir().unwrap();
    config.data_root = root.path().into();
    let state = crate::connect(config, true).await.unwrap();
    let host = format!("provider-{}.test", Uuid::new_v4().simple());
    let integration = Integration {
        id: Uuid::new_v4(),
        kind: "tmdb".into(),
        base_url: format!("https://{host}"),
        encrypted_secret: security::encrypt("fixture-key", &state.config.master_key).unwrap(),
        options: json!({"cache_ttl_seconds":3600}),
    };
    let key = configuration_cache_key(&state, &integration);
    let rate_key = format!(
        "foxytail:provider:{}",
        security::digest(&format!("tmdb:{host}"))
    );
    let outcome = std::panic::AssertUnwindSafe(async {
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret,options) VALUES($1,$2,'Configuration cache test',$3,$4,$5)")
            .bind(integration.id).bind(&integration.kind).bind(&integration.base_url).bind(&integration.encrypted_secret).bind(&integration.options).execute(&state.db).await.unwrap();
        let configuration = json!({"images":{"secure_base_url":"https://image.tmdb.org/t/p/","poster_sizes":["w500"],"backdrop_sizes":["w780"]}});
        let mut redis = state.redis.clone();
        redis::cmd("SET").arg(&key).arg(configuration.to_string()).arg("EX").arg(120).query_async::<String>(&mut redis).await.unwrap();
        transport::failure(&state, &integration, Some(90)).await.unwrap();
        assert_eq!(json_response(&state,&integration,Some("/3/configuration"),None,None).await.unwrap(), configuration);
        let ttl:i64 = redis::cmd("TTL").arg(&key).query_async(&mut redis).await.unwrap();
        assert!((115..=120).contains(&ttl));
        let changed = Integration { options:json!({"cache_ttl_seconds":1800}), ..integration.clone() };
        assert_ne!(configuration_cache_key(&state,&changed),key);
        assert_eq!(json_response(&state,&changed,Some("/3/configuration"),None,None).await.unwrap_err().1,"provider_configuration_changed");
        sqlx::query("UPDATE integrations SET enabled=false WHERE id=$1").bind(integration.id).execute(&state.db).await.unwrap();
        assert_eq!(json_response(&state,&integration,Some("/3/configuration"),None,None).await.unwrap_err().1,"provider_disabled");
        sqlx::query("UPDATE integrations SET enabled=true WHERE id=$1").bind(integration.id).execute(&state.db).await.unwrap();
        redis::cmd("PEXPIREAT").arg(&key).arg(1).query_async::<i64>(&mut redis).await.unwrap();
        assert_eq!(json_response(&state,&integration,Some("/3/configuration"),None,None).await.unwrap_err().1,"provider_cooling_down");
    }).catch_unwind().await;
    redis::cmd("DEL")
        .arg(&key)
        .arg(format!("{rate_key}:gate"))
        .arg(format!("{rate_key}:failures"))
        .arg(format!("{rate_key}:cooldown"))
        .query_async::<i64>(&mut state.redis.clone())
        .await
        .unwrap();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
