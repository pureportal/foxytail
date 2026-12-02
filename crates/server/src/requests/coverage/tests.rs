mod books;
mod fixtures;
mod music;
mod release_groups;
mod television;

use super::*;
use crate::{
    auth,
    config::Config,
    jobs,
    requests::{creation, scope::RequestScope},
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, header},
};
use fixtures::{library, media, source};
use futures_util::FutureExt;
use serde_json::json;

#[tokio::test]
#[ignore = "Uses supplied PostgreSQL/Redis and actual FFmpeg-generated catalog media"]
async fn canonical_catalog_fulfills_requests_and_recovers_without_downloading() {
    dotenvy::dotenv().ok();
    let root = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("catalog_coverage_{}", Uuid::new_v4().simple());
    config.data_root = root.path().into();
    let schema = config.schema.clone();
    let state = crate::connect(config, true).await.unwrap();
    let account = auth::insert_account(
        &state,
        auth::AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "catalog".into(),
            password: "Catalog coverage password".into(),
            adult: true,
            admin: true,
        },
    )
    .await
    .unwrap();
    let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    let (token, identity) = auth::new_session(&state, account, profile, "Catalog test", false)
        .await
        .unwrap();
    let mut headers = HeaderMap::new();
    headers.insert(
        header::AUTHORIZATION,
        format!("Bearer {token}").parse().unwrap(),
    );
    let integrations = || async {
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM integrations")
            .fetch_one(&state.db)
            .await
            .unwrap()
    };
    let bundled = integrations().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        verify_movies(&state, &identity, &headers, root.path()).await;
        let identity = auth::session_identity(
            &mut state.db.acquire().await.unwrap(),
            identity.session_id,
            identity.profile_id,
        )
        .await
        .unwrap();
        television::verify(&state, &identity, &headers, root.path()).await;
        music::verify(&state, &identity, root.path()).await;
        books::verify(&state, &identity, root.path()).await;
        release_groups::verify(&state, &identity, root.path()).await;
        assert_eq!(
            sqlx::query_scalar::<_, i64>("SELECT count(*) FROM acquisitions")
                .fetch_one(&state.db)
                .await
                .unwrap(),
            0
        );
        assert_eq!(integrations().await, bundled);
    })
    .catch_unwind()
    .await;
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}

async fn verify_movies(
    state: &AppState,
    identity: &auth::Identity,
    headers: &HeaderMap,
    root: &std::path::Path,
) {
    eprintln!(
        "Catalog coverage: existing movie, conflicting identities, extras, approval, loss and recovery"
    );
    let directory = root.join("movies");
    tokio::fs::create_dir_all(&directory).await.unwrap();
    media(state, &directory.join("movie.mp4"), &[]).await;
    tokio::fs::write(directory.join("movie.nfo"),"<movie><title>Catalog movie</title><uniqueid type='tmdb'>42</uniqueid><uniqueid type='imdb'>tt0000042</uniqueid></movie>").await.unwrap();
    let library = library(state, &directory, "movie").await;
    jobs::scan_library(state, library).await.unwrap();
    let input = creation::ResolvedRequest {
        title: "Catalog movie".into(),
        kind: "movie".into(),
        protected: false,
        scope: RequestScope::Title,
        source: Some(source(
            "tmdb",
            "movie",
            "42",
            json!({"title":"Catalog movie"}),
        )),
        episodes: Vec::new(),
        languages: Vec::new(),
        resolution: None,
        upgrade_files: Vec::new(),
    };
    let created = creation::create(state, identity, &input).await.unwrap();
    assert_eq!(created.status, "available");
    let detail = crate::requests::detail(State(state.clone()), headers.clone(), Path(created.id))
        .await
        .unwrap()
        .0;
    assert_eq!(detail.items.len(), 1);
    let item = detail.items[0].id;
    let edition: Uuid = sqlx::query_scalar("SELECT edition_id FROM movie_items WHERE item_id=$1")
        .bind(item)
        .fetch_one(&state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE movie_items SET edition_id=NULL,extra_type='trailer' WHERE item_id=$1")
        .bind(item)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(!refresh(state, created.id).await.unwrap());
    assert_eq!(
        fixtures::status(state, created.id).await,
        (
            "needs_attention".into(),
            Some("catalog_media_unavailable".into())
        )
    );
    sqlx::query("UPDATE movie_items SET edition_id=$2,extra_type=NULL WHERE item_id=$1")
        .bind(item)
        .bind(edition)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(refresh(state, created.id).await.unwrap());
    let mut conflicting = input.source.clone().unwrap();
    conflicting.external_ids["imdb:movie"] = json!({"entity":"movie","id":"tt9999999"});
    sqlx::query("UPDATE requests SET source_metadata=$2 WHERE id=$1")
        .bind(created.id)
        .bind(json!(conflicting))
        .execute(&state.db)
        .await
        .unwrap();
    assert!(!refresh(state, created.id).await.unwrap());
    sqlx::query("UPDATE requests SET source_metadata=$2,status='awaiting_approval' WHERE id=$1")
        .bind(created.id)
        .bind(json!(input.source))
        .execute(&state.db)
        .await
        .unwrap();
    assert!(!refresh(state, created.id).await.unwrap());
    assert_eq!(
        fixtures::status(state, created.id).await.0,
        "awaiting_approval"
    );
    let transition = crate::requests::Transition {
        status: "monitoring".into(),
        reason: None,
    };
    crate::requests::transition(
        State(state.clone()),
        headers.clone(),
        Path(created.id),
        axum::Json(transition),
    )
    .await
    .unwrap();
    assert_eq!(fixtures::status(state, created.id).await.0, "available");
    sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
        .bind(library)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(!refresh(state, created.id).await.unwrap());
    sqlx::query("UPDATE libraries SET protected=false WHERE id=$1")
        .bind(library)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(refresh(state, created.id).await.unwrap());
    tokio::fs::rename(directory.join("movie.mp4"), directory.join("movie.hidden"))
        .await
        .unwrap();
    jobs::scan_library(state, library).await.unwrap();
    super::library(state, library).await.unwrap();
    assert_eq!(
        fixtures::status(state, created.id).await.0,
        "needs_attention"
    );
    tokio::fs::rename(directory.join("movie.hidden"), directory.join("movie.mp4"))
        .await
        .unwrap();
    jobs::scan_library(state, library).await.unwrap();
    super::library(state, library).await.unwrap();
    assert_eq!(fixtures::status(state, created.id).await.0, "available");
    let history: i64 =
        sqlx::query_scalar("SELECT count(*) FROM request_history WHERE request_id=$1")
            .bind(created.id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    super::library(state, library).await.unwrap();
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM request_history WHERE request_id=$1")
            .bind(created.id)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        history
    );
}
