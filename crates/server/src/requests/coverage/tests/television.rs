use super::{fixtures, *};
use crate::requests::scope::ExpectedEpisode;

pub(super) async fn verify(
    state: &AppState,
    identity: &auth::Identity,
    headers: &HeaderMap,
    root: &std::path::Path,
) {
    eprintln!(
        "Catalog coverage: partial seasons, combined files, alternate versions and protected libraries"
    );
    let mut libraries = Vec::new();
    for name in ["series-main", "series-alternative"] {
        let directory = root.join(name);
        tokio::fs::create_dir_all(&directory).await.unwrap();
        fixtures::media(state, &directory.join("S01E01.mp4"), &[]).await;
        tokio::fs::write(
            directory.join("tvshow.nfo"),
            "<tvshow><title>Catalog series</title><uniqueid type='tmdb'>77</uniqueid></tvshow>",
        )
        .await
        .unwrap();
        tokio::fs::write(directory.join("S01E01.nfo"),"<episodedetails><title>First</title><season>1</season><episode>1</episode><uniqueid type='tmdb'>7701</uniqueid></episodedetails>").await.unwrap();
        let library = fixtures::library(state, &directory, "series").await;
        jobs::scan_library(state, library).await.unwrap();
        libraries.push(library);
    }
    let input = creation::ResolvedRequest {
        title: "Catalog series".into(),
        kind: "series".into(),
        protected: false,
        scope: RequestScope::Season { season: 1 },
        source: Some(fixtures::source(
            "tmdb",
            "tv",
            "77",
            json!({"title":"Catalog series"}),
        )),
        episodes: (1..=3)
            .map(|episode| ExpectedEpisode {
                season: 1,
                episode,
                provider_id: Some(format!("770{episode}")),
                title: None,
                air_date: None,
            })
            .collect(),
        languages: Vec::new(),
        resolution: None,
        upgrade_files: Vec::new(),
    };
    let created = creation::create(state, identity, &input).await.unwrap();
    assert_eq!(created.status, "monitoring");
    assert_eq!(
        fixtures::status(state, created.id).await.1.as_deref(),
        Some("episodes_pending")
    );
    let detail = crate::requests::detail(State(state.clone()), headers.clone(), Path(created.id))
        .await
        .unwrap()
        .0;
    assert_eq!(detail.items.len(), 2);
    assert_eq!(
        detail
            .episodes
            .iter()
            .map(|episode| episode.available)
            .collect::<Vec<_>>(),
        vec![true, false, false]
    );
    let directory = root.join("series-main");
    tokio::fs::copy(
        directory.join("S01E01.mp4"),
        directory.join("S01E02-E03.mp4"),
    )
    .await
    .unwrap();
    tokio::fs::write(directory.join("S01E02-E03.nfo"),"<episodedetails><season>1</season><episode>2</episode><episode>3</episode></episodedetails>").await.unwrap();
    for episode in [2, 3] {
        tokio::fs::write(directory.join(format!("S01E02-E03-S01E0{episode}.nfo")),format!("<episodedetails><title>Episode {episode}</title><season>1</season><episode>{episode}</episode><uniqueid type='tmdb'>770{episode}</uniqueid></episodedetails>")).await.unwrap();
    }
    jobs::scan_library(state, libraries[0]).await.unwrap();
    sqlx::query("UPDATE jobs SET available_at=CASE WHEN kind='request_coverage' THEN now() ELSE now()+interval '1 day' END WHERE state='queued'").execute(&state.db).await.unwrap();
    while sqlx::query_scalar::<_,bool>("SELECT EXISTS(SELECT 1 FROM jobs WHERE kind='request_coverage' AND state='queued' AND available_at<=now())").fetch_one(&state.db).await.unwrap() {
        assert!(jobs::run_one(state,jobs::Workload::Library).await.unwrap());
    }
    assert_eq!(fixtures::status(state, created.id).await.0, "available");
    let links: i64 =
        sqlx::query_scalar("SELECT count(*) FROM request_episode_items WHERE request_id=$1")
            .bind(created.id)
            .fetch_one(&state.db)
            .await
            .unwrap();
    assert_eq!(links, 4);
    let viewer = auth::insert_account(
        state,
        auth::AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: "catalog-viewer".into(),
            password: "Catalog viewer password".into(),
            admin: false,
            adult: false,
        },
    )
    .await
    .unwrap();
    let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(viewer)
        .fetch_one(&state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
        .bind(libraries[0])
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)")
        .bind(created.id)
        .bind(profile)
        .execute(&state.db)
        .await
        .unwrap();
    let (token, _) = auth::new_session(state, viewer, profile, "Coverage viewer", false)
        .await
        .unwrap();
    let mut viewer_headers = HeaderMap::new();
    viewer_headers.insert(
        header::AUTHORIZATION,
        format!("Bearer {token}").parse().unwrap(),
    );
    let detail = crate::requests::detail(State(state.clone()), viewer_headers, Path(created.id))
        .await
        .unwrap()
        .0;
    assert_eq!(detail.items.len(), 1);
    assert_eq!(
        detail
            .episodes
            .iter()
            .map(|episode| episode.available)
            .collect::<Vec<_>>(),
        vec![true, false, false]
    );
    sqlx::query("UPDATE libraries SET protected=false WHERE id=$1")
        .bind(libraries[0])
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE media_files SET available=false WHERE item_id IN (SELECT item_id FROM request_episode_items WHERE request_id=$1 AND episode=1)").bind(created.id).execute(&state.db).await.unwrap();
    assert!(!refresh(state, created.id).await.unwrap());
    assert_eq!(
        fixtures::status(state, created.id).await.0,
        "needs_attention"
    );
    sqlx::query("UPDATE media_files SET available=true WHERE item_id IN (SELECT id FROM items WHERE library_id=$1)").bind(libraries[1]).execute(&state.db).await.unwrap();
    assert!(refresh(state, created.id).await.unwrap());
    let unresolved = creation::ResolvedRequest {
        scope: RequestScope::Season { season: 2 },
        episodes: Vec::new(),
        ..input
    };
    assert_eq!(
        creation::create(state, identity, &unresolved)
            .await
            .unwrap()
            .status,
        "monitoring"
    );
    eprintln!("Catalog coverage: absolute anime coordinates");
    let directory = root.join("anime");
    tokio::fs::create_dir_all(&directory).await.unwrap();
    fixtures::media(state, &directory.join("Catalog - 012.mp4"), &[]).await;
    tokio::fs::write(
        directory.join("tvshow.nfo"),
        "<tvshow><title>Catalog anime</title><uniqueid type='anilist' entity='anime'>88</uniqueid></tvshow>",
    )
    .await
    .unwrap();
    let library = fixtures::library(state, &directory, "anime").await;
    jobs::scan_library(state, library).await.unwrap();
    let scope = RequestScope::AbsoluteEpisode { episode: 12 };
    let input = creation::ResolvedRequest {
        title: "Catalog anime".into(),
        kind: "anime".into(),
        protected: false,
        episodes: scope.explicit_episode().into_iter().collect(),
        scope,
        source: Some(fixtures::source(
            "anilist",
            "anime",
            "88",
            json!({"title":"Catalog anime"}),
        )),
        languages: Vec::new(),
        resolution: None,
        upgrade_files: Vec::new(),
    };
    assert_eq!(
        creation::create(state, identity, &input)
            .await
            .unwrap()
            .status,
        "available"
    );
}
