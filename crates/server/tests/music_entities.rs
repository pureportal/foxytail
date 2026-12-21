#[path = "support/locks.rs"]
mod locks;
#[allow(dead_code)]
#[path = "support/pairing.rs"]
mod pairing;
#[path = "music_entities/sources.rs"]
mod source_consistency;
#[allow(dead_code)]
#[path = "support/music_entities.rs"]
mod support;

use futures_util::FutureExt;
use pairing::{Fixture, response_json};
use reqwest::Method;
use serde_json::{Value, json};
use support::*;
use uuid::Uuid;

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and real FFmpeg in an isolated schema"]
async fn entity_overrides_survive_scans_and_undo_follows_current_source_without_changing_files() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let actor = fixture.actor("editor", true, true).await;
        let catalog = catalog(&fixture, &actor).await;
        let artist = edit(&fixture, &actor, "artist", catalog.artist, 0, json!({"name":"  Canonical artist  "})).await;
        assert_eq!(artist["fields"]["name"], "Canonical artist");
        let release = edit(&fixture, &actor, "release", catalog.release, 0, json!({"title":"Album correction","edition":null,"catalog_number":"CAT-42","label":"Edited label","year":1999})).await;
        assert_eq!(release["revision"], 1);
        assert!(release["fields"]["edition"].is_null());
        media_server::jobs::scan_library(&fixture.state, catalog.library).await.unwrap();
        media_server::music::index::rebuild(&fixture.state, catalog.library).await.unwrap();
        assert_eq!(inspect(&fixture, &actor, "artist", catalog.artist).await, artist);
        assert_eq!(inspect(&fixture, &actor, "release", catalog.release).await, release);

        let mut tx = fixture.state.db.begin().await.unwrap();
        media_server::metadata::apply_sources(&mut tx, catalog.item, vec![("tags", Some(json!({"fields":{"title":"Track","album":"New tag album","edition":"Updated edition","label":"New tag label","year":2025,"artist_credits":[{"name":"Credited alias","canonical_name":"New source artist","artist_id":"00000000-0000-4000-8000-000000000080"}],"musicbrainz_releaseid":"00000000-0000-4000-8000-000000000081"}})))]).await.unwrap();
        media_server::music::index::sync(&mut tx, catalog.item).await.unwrap();
        tx.commit().await.unwrap();
        let current = inspect(&fixture, &actor, "release", catalog.release).await;
        assert_eq!(current["revision"], 2);
        assert_eq!(current["fields"]["title"], "Album correction");
        assert_eq!(current["sourceFields"]["title"], "New tag album");
        let current_artist = inspect(&fixture, &actor, "artist", catalog.artist).await;
        assert_eq!(current_artist["sourceFields"]["name"], "New source artist");
        assert_eq!(current_artist["fields"]["name"], "Canonical artist");
        let reset = edit(&fixture, &actor, "release", catalog.release, 2, json!({"title":"Album correction"})).await;
        assert_eq!(reset["fields"]["label"], "New tag label");
        assert_eq!(reset["fields"]["edition"], "Updated edition");
        let history = response_json(fixture.request(Method::GET, &format!("/api/v1/music-entities/{}/metadata-history?kind=release", catalog.release), Some(&actor.token), Value::Null).await, 200).await;
        assert_eq!(history["items"].as_array().unwrap().len(), 2);
        let first = history["items"][1]["id"].as_i64().unwrap();
        let restored = response_json(fixture.request(Method::POST, &format!("/api/v1/music-entities/{}/restore-metadata?kind=release", catalog.release), Some(&actor.token), json!({"historyId":first,"revision":3})).await, 200).await;
        assert_eq!(restored["overrides"], json!({}));
        assert_eq!(restored["fields"]["title"], "New tag album");
        assert_eq!(restored["fields"]["label"], "New tag label");
        let reset_artist = edit(&fixture, &actor, "artist", catalog.artist, 2, json!({})).await;
        assert_eq!(reset_artist["fields"]["name"], "New source artist");
        let album = response_json(fixture.request(Method::GET, &format!("/api/v1/albums/{}", catalog.release), Some(&actor.token), Value::Null).await, 200).await;
        assert_eq!(album["release"]["title"], "New tag album");
        assert_eq!(media_server::jobs::fingerprint(&catalog.file).await.unwrap(), catalog.fingerprint);
    }).catch_unwind().await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and real FFmpeg in an isolated schema"]
async fn edits_validate_fields_reject_stale_revisions_and_paginate_entity_scoped_history() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let actor = fixture.actor("editor", true, true).await;
        let catalog = catalog(&fixture, &actor).await;
        let route = format!(
            "/api/v1/music-entities/{}/metadata?kind=release",
            catalog.release
        );
        let history_route = format!(
            "/api/v1/music-entities/{}/metadata-history?kind=release",
            catalog.release
        );
        for overrides in [
            json!({"title":null}),
            json!({"title":" "}),
            json!({"title":"bad\ntext"}),
            json!({"title":"é".repeat(151)}),
            json!({"year":0}),
            json!({"year":10000}),
            json!({"year":2026.5}),
            json!({"year":"2026"}),
            json!({"group_id":Uuid::new_v4()}),
            json!([]),
        ] {
            assert_eq!(
                fixture
                    .request(
                        Method::PATCH,
                        &route,
                        Some(&actor.token),
                        json!({"revision":0,"overrides":overrides})
                    )
                    .await
                    .status(),
                422
            );
        }
        let unchanged = edit(&fixture, &actor, "release", catalog.release, 0, json!({})).await;
        assert_eq!(unchanged["revision"], 0);
        for revision in 0..55 {
            let edited = edit(
                &fixture,
                &actor,
                "release",
                catalog.release,
                revision,
                json!({"title":format!("Album {revision}")}),
            )
            .await;
            assert_eq!(edited["revision"], revision + 1);
        }
        assert_eq!(
            fixture
                .request(
                    Method::PATCH,
                    &route,
                    Some(&actor.token),
                    json!({"revision":0,"overrides":{"label":"Stale"}})
                )
                .await
                .status(),
            409
        );
        let page = response_json(
            fixture
                .request(
                    Method::GET,
                    &format!("{history_route}&limit=50"),
                    Some(&actor.token),
                    Value::Null,
                )
                .await,
            200,
        )
        .await;
        assert_eq!(page["items"].as_array().unwrap().len(), 50);
        let cursor = page["nextCursor"].as_str().unwrap();
        let older = response_json(
            fixture
                .request(
                    Method::GET,
                    &format!("{history_route}&limit=50&cursor={cursor}"),
                    Some(&actor.token),
                    Value::Null,
                )
                .await,
            200,
        )
        .await;
        assert_eq!(older["items"].as_array().unwrap().len(), 5);
        assert!(older["nextCursor"].is_null());
        let history = page["items"][0]["id"].as_i64().unwrap();
        assert_eq!(
            fixture
                .request(
                    Method::POST,
                    &format!(
                        "/api/v1/music-entities/{}/restore-metadata?kind=artist",
                        catalog.artist
                    ),
                    Some(&actor.token),
                    json!({"historyId":history,"revision":0})
                )
                .await
                .status(),
            404
        );
        assert_eq!(
            fixture
                .request(
                    Method::POST,
                    &format!(
                        "/api/v1/music-entities/{}/restore-metadata?kind=release",
                        catalog.release
                    ),
                    Some(&actor.token),
                    json!({"historyId":history,"revision":54})
                )
                .await
                .status(),
            409
        );
        let listener = fixture.actor("listener", false, false).await;
        for path in [&route, &history_route] {
            assert_eq!(
                fixture
                    .request(Method::GET, path, Some(&listener.token), Value::Null)
                    .await
                    .status(),
                403
            );
        }
        assert_eq!(
            fixture
                .request(
                    Method::PATCH,
                    &route,
                    Some(&listener.token),
                    json!({"revision":55,"overrides":{}})
                )
                .await
                .status(),
            403
        );
        assert_eq!(
            fixture
                .request(
                    Method::GET,
                    &format!(
                        "/api/v1/music-entities/{}/metadata?kind=release",
                        Uuid::new_v4()
                    ),
                    Some(&actor.token),
                    Value::Null
                )
                .await
                .status(),
            404
        );
        sqlx::query("UPDATE libraries SET protected=true WHERE id=$1")
            .bind(catalog.library)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        assert_eq!(
            fixture
                .request(Method::GET, &route, Some(&actor.token), Value::Null)
                .await
                .status(),
            404
        );
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and real FFmpeg in an isolated schema"]
async fn delayed_edits_recheck_current_administration_session_and_library_before_mutating() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("owner", true, true).await;
        let catalog = catalog(&fixture, &owner).await;
        let route = format!("/api/v1/music-entities/{}/metadata?kind=artist", catalog.artist);
        for (index, change) in ["administration", "revoked", "expired", "protected", "unavailable"].into_iter().enumerate() {
            let actor = fixture.actor(&format!("editor{index}"), true, true).await;
            let mut hold = fixture.state.db.begin().await.unwrap();
            sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':music:' || $1,0))").bind(catalog.library.to_string()).execute(&mut *hold).await.unwrap();
            let holder = sqlx::query_scalar("SELECT pg_backend_pid()").fetch_one(&mut *hold).await.unwrap();
            let future = fixture.request(Method::PATCH, &route, Some(&actor.token), json!({"revision":0,"overrides":{"name":"Unauthorized change"}}));
            tokio::pin!(future);
            let response = async {
                locks::blocked_by(&fixture.state.db, holder).await;
                match change {
                    "administration" => { sqlx::query("UPDATE accounts SET admin=false WHERE id=$1").bind(actor.account).execute(&fixture.state.db).await.unwrap(); },
                    "revoked" => { sqlx::query("UPDATE sessions SET revoked=true WHERE id=$1").bind(actor.session).execute(&fixture.state.db).await.unwrap(); },
                    "expired" => { sqlx::query("UPDATE sessions SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1").bind(actor.session).execute(&fixture.state.db).await.unwrap(); },
                    "protected" => { sqlx::query("UPDATE libraries SET protected=true WHERE id=$1").bind(catalog.library).execute(&fixture.state.db).await.unwrap(); },
                    "unavailable" => { sqlx::query("UPDATE libraries SET available=false WHERE id=$1").bind(catalog.library).execute(&fixture.state.db).await.unwrap(); },
                    _ => unreachable!(),
                }
                hold.rollback().await.unwrap();
            };
            let (result, ()) = tokio::join!(&mut future, response);
            assert_eq!(result.status().as_u16(), match change { "administration" => 403, "revoked" | "expired" => 401, _ => 404 });
            sqlx::query("UPDATE libraries SET available=true,protected=false WHERE id=$1").bind(catalog.library).execute(&fixture.state.db).await.unwrap();
        }
        let unchanged = inspect(&fixture, &owner, "artist", catalog.artist).await;
        assert_eq!(unchanged["revision"], 0);
        assert_eq!(sqlx::query_scalar::<_,i64>("SELECT count(*) FROM music_entity_history").fetch_one(&fixture.state.db).await.unwrap(), 0);
    }).catch_unwind().await;
    fixture.finish(outcome).await;
}
