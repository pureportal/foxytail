use super::{CatalogClient, ids, library};
use media_server::{AppState, auth::Identity};
use serde_json::json;
use std::collections::HashSet;
use uuid::Uuid;

pub(super) async fn verify(state: &AppState, client: &CatalogClient, identity: &Identity) {
    let library = library(state, "grouped", false).await;
    sqlx::query("INSERT INTO tv_series(id,library_id,identity_key,title,sort_title,kind) SELECT md5('series-'||n)::uuid,$1,n::text,'Series '||n,n::text,'series' FROM generate_series(1,2) n")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title,metadata,created_at) SELECT md5('episode-'||n)::uuid,$1,'series','Episode '||n,n::text,jsonb_build_object('series_title','Series '||((n-1)/3+1)),'2026-01-01'::timestamptz+n*interval '1 second' FROM generate_series(1,6) n")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO tv_episodes(id,library_id,series_id,absolute_number) SELECT md5('episode-'||n)::uuid,$1,md5('series-'||((n-1)/3+1))::uuid,(n-1)%3+1 FROM generate_series(1,6) n")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO tv_episode_items(episode_id,item_id,library_id) SELECT id,id,library_id FROM tv_episodes WHERE library_id=$1")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO tv_episode_items(episode_id,item_id,library_id) VALUES(md5('episode-2')::uuid,md5('episode-1')::uuid,$1)")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title,created_at) SELECT md5(n)::uuid,$1,'movie',n,n,'2026-01-02' FROM unnest(ARRAY['movie-card','import-card']) n")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title) VALUES(md5('movie-work')::uuid,$1,'movie-work','Movie','movie')")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO movie_items(item_id,library_id,movie_id,extra_type) VALUES(md5('movie-card')::uuid,$1,md5('movie-work')::uuid,'trailer')")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO catalog_imports(item_id,library_id,provider,entity,external_id,series_id) VALUES(md5('import-card')::uuid,$1,'tmdb','series','1',md5('series-1')::uuid)")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO artwork_blobs(library_id,fingerprint,bytes,width,height,ready) SELECT $1,repeat(n::text,64),1,1,1,true FROM generate_series(1,3) n")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO artwork_links(library_id,series_id,fingerprint,source_key,source_revision) SELECT $1,id,repeat('1',64),'series','1' FROM tv_series WHERE library_id=$1")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO artwork_links(library_id,item_id,fingerprint,source_key,source_revision) VALUES($1,md5('episode-6')::uuid,repeat('2',64),'item','1')")
        .bind(library).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO artwork_links(library_id,movie_id,fingerprint,source_key,source_revision) VALUES($1,md5('movie-work')::uuid,repeat('3',64),'movie','1')")
        .bind(library).execute(&state.db).await.unwrap();
    let base = [("library_id", library.to_string())];
    let ungrouped = client.page(&base).await;
    assert_eq!(ids(&ungrouped).len(), 8);
    let expected: Vec<Uuid> = ungrouped["items"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|item| {
            ["Episode 3", "Episode 6", "movie-card", "import-card"]
                .contains(&item["title"].as_str().unwrap())
        })
        .map(|item| item["id"].as_str().unwrap().parse().unwrap())
        .collect();
    let mut parameters = base.to_vec();
    parameters.extend([("group_titles", "true".into()), ("limit", "1".into())]);
    let mut visited = Vec::new();
    loop {
        let page = client.page(&parameters).await;
        assert_eq!(ids(&page).len(), 1);
        let item = &page["items"][0];
        let (kind, fingerprint) = match item["title"].as_str().unwrap() {
            "Series 2" => ("item", '2'),
            "Movie" => ("movie", '3'),
            _ => ("series", '1'),
        };
        assert_eq!(item["artwork"]["kind"], kind);
        assert_eq!(
            item["artwork"]["fingerprint"],
            fingerprint.to_string().repeat(64)
        );
        visited.extend(ids(&page));
        assert!(
            visited.len() <= expected.len(),
            "Repeated series on a later page"
        );
        let Some(cursor) = page["nextCursor"].as_str() else {
            break;
        };
        parameters.truncate(3);
        parameters.push(("cursor", cursor.into()));
    }
    assert_eq!(visited, expected);
    assert_eq!(visited.iter().collect::<HashSet<_>>().len(), 4);
    let mut titled = base.to_vec();
    titled.extend([("group_titles", "true".into()), ("sort", "title".into())]);
    let page = client.page(&titled).await;
    let names: Vec<(&str, Option<&str>, i64)> = page["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| {
            (
                item["title"].as_str().unwrap(),
                item["parentTitle"].as_str(),
                item["groupSize"].as_i64().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        names,
        [
            ("Series 1", Some("Series 1"), 3),
            ("Series 2", Some("Series 2"), 3),
            ("import-card", None, 1),
            ("Movie", Some("Movie"), 1),
        ]
    );
    for (section, expected) in [("series", 2), ("movies", 2), ("music", 0)] {
        let mut filtered = base.to_vec();
        filtered.extend([("group_titles", "true".into()), ("section", section.into())]);
        assert_eq!(
            ids(&client.page(&filtered).await).len(),
            expected,
            "{section}"
        );
    }
    parameters.truncate(2);
    parameters.push(("query", "Episode 1".into()));
    let searched = client.page(&parameters).await;
    assert_eq!(ids(&searched).len(), 1);
    assert_eq!(searched["items"][0]["title"], "Series 1");
    assert_eq!(searched["items"][0]["groupSize"], 1);
    assert_eq!(searched["items"][0]["metadata"]["series_title"], "Series 1");
    let older = ids(&searched)[0];
    sqlx::query("INSERT INTO favorites(profile_id,item_id) VALUES($1,$2)")
        .bind(identity.profile_id)
        .bind(older)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO progress(profile_id,item_id,position,duration) VALUES($1,$2,20,100)")
        .bind(identity.profile_id)
        .bind(older)
        .execute(&state.db)
        .await
        .unwrap();
    for filter in ["favorites", "continue_watching"] {
        parameters.truncate(2);
        parameters.push((filter, "true".into()));
        let page = client.page(&parameters).await;
        assert_eq!(ids(&page), vec![older]);
        assert_eq!(page["items"][0]["position"], 20);
        assert_eq!(page["items"][0]["favorite"], true);
    }
    let mut fresh = base.to_vec();
    fresh.push(("unwatched", "true".into()));
    let unwatched = ids(&client.page(&fresh).await);
    assert_eq!(unwatched.len(), 7);
    assert!(!unwatched.contains(&older));
    sqlx::query(
        "UPDATE artwork_blobs SET ready=false WHERE library_id=$1 AND fingerprint=repeat('2',64)",
    )
    .bind(library)
    .execute(&state.db)
    .await
    .unwrap();
    parameters.truncate(2);
    parameters.push(("query", "Episode 6".into()));
    let page = client.page(&parameters).await;
    assert_eq!(page["items"][0]["artwork"]["kind"], "series");
    sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
        .bind(library)
        .execute(&state.db)
        .await
        .unwrap();
    assert!(ids(&client.page(&parameters).await).is_empty());
    sqlx::query("INSERT INTO library_grants(library_id,profile_id) VALUES($1,$2)")
        .bind(library)
        .bind(identity.profile_id)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE sessions SET unlocked_until=now()+interval '15 minutes' WHERE id=$1")
        .bind(identity.session_id)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("UPDATE artwork_links SET credit=$2 WHERE library_id=$1")
        .bind(library)
        .bind(json!({"provider":"tmdb"}))
        .execute(&state.db)
        .await
        .unwrap();
    let page = client.page(&parameters).await;
    assert_eq!(ids(&page).len(), 1);
    assert!(page["items"][0]["artwork"].is_null());
}
