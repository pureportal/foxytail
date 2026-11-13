use super::{Api, queued, video};
use media_server::{AppState, jobs};
use reqwest::Method;
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;

pub(super) async fn verify(
    state: &AppState,
    api: &Api,
    integration: Uuid,
    library: Uuid,
    incoming: &Path,
) {
    for (scope, numbers) in [
        (json!({"type":"title"}), json!([1])),
        (json!({"type":"episode","season":1,"episode":1}), json!([1])),
        (json!({"type":"season","season":0}), json!([])),
        (json!({"type":"season","season":0}), json!([1, 1])),
        (json!({"type":"season","season":0}), json!([0])),
        (json!({"type":"season","season":0}), json!([10001])),
    ] {
        let response = api.call(Method::POST, "/api/v1/requests", json!({
            "kind":"series","title":"Invalid manual season","scope":scope,"episode_numbers":numbers
        })).await;
        assert_eq!(response.status(), 400);
        assert_eq!(
            response.json::<Value>().await.unwrap()["error"],
            "invalid_request_episodes"
        );
    }
    let input = json!({"kind":"series","title":"Manual complete season","scope":{"type":"season","season":0},"episode_numbers":[3,1]});
    let response = api
        .call(Method::POST, "/api/v1/requests", input.clone())
        .await;
    assert_eq!(response.status(), 200);
    let created: Value = response.json().await.unwrap();
    let request: Uuid = serde_json::from_value(created["id"].clone()).unwrap();
    let mut reordered = input.clone();
    reordered["episode_numbers"] = json!([1, 3]);
    let duplicate = api.call(Method::POST, "/api/v1/requests", reordered).await;
    assert_eq!(duplicate.status(), 200);
    assert_eq!(
        duplicate.json::<Value>().await.unwrap()["id"],
        created["id"]
    );
    let mut conflicting = input;
    conflicting["episode_numbers"] = json!([1, 2, 3]);
    let conflict = api
        .call(Method::POST, "/api/v1/requests", conflicting)
        .await;
    assert_eq!(conflict.status(), 409);
    assert_eq!(
        conflict.json::<Value>().await.unwrap()["error"],
        "request_episodes_changed"
    );
    let mut originals = Vec::new();
    for (episode, complete) in [(1, false), (2, false), (3, true)] {
        let acquisition = Uuid::new_v4();
        let folder = format!("foxytail-{acquisition}");
        let source = incoming.join(&folder);
        tokio::fs::create_dir(&source).await.unwrap();
        video(
            state,
            &source.join("episode.mp4"),
            if complete { "blue" } else { "red" },
        )
        .await;
        tokio::fs::write(source.join("episode.nfo"), format!("<episodedetails><title>Season episode {episode}</title><season>0</season><episode>{episode}</episode></episodedetails>")).await.unwrap();
        sqlx::query("UPDATE requests SET status='validating' WHERE id=$1")
            .bind(request)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,library_id,fingerprint,download_id,status,source_directory) VALUES($1,$2,$3,$4,$5,$5,'validating',$6)")
            .bind(acquisition).bind(request).bind(integration).bind(library).bind(acquisition.to_string()).bind(format!("/downloads/{folder}")).execute(&state.db).await.unwrap();
        let result = media_server::acquisition_import::run(state, acquisition).await;
        let detail = api.get(&format!("/api/v1/requests/{request}")).await;
        assert_eq!(detail["episodes"].as_array().unwrap().len(), 2);
        let numbers: Vec<_> = detail["episodes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|episode| episode["episode"].as_u64().unwrap())
            .collect();
        assert_eq!(numbers, vec![1, 3]);
        if episode == 2 {
            assert_eq!(result.unwrap_err().to_string(), "import_episode_scope");
            assert_eq!(detail["request"]["status"], "needs_attention");
            assert_eq!(detail["items"].as_array().unwrap().len(), 1);
            continue;
        }
        result.unwrap();
        assert_eq!(
            detail["request"]["status"],
            if complete { "available" } else { "monitoring" }
        );
        assert_eq!(detail["episodes"][0]["available"], true);
        assert_eq!(detail["episodes"][1]["available"], complete);
        let item = detail["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["metadata"]["episode_numbers"] == json!([episode]))
            .unwrap();
        let path: String =
            sqlx::query_scalar("SELECT path FROM media_files WHERE item_id=$1 AND available")
                .bind(serde_json::from_value::<Uuid>(item["id"].clone()).unwrap())
                .fetch_one(&state.db)
                .await
                .unwrap();
        assert_eq!(
            jobs::fingerprint(&source.join("episode.mp4"))
                .await
                .unwrap(),
            jobs::fingerprint(Path::new(&path)).await.unwrap()
        );
        let expected: Value = sqlx::query_scalar("SELECT c.payload FROM tv_expected_catalogs c JOIN tv_series s ON s.id=c.series_id WHERE s.library_id=$1 AND c.source_key=$2")
            .bind(library).bind(format!("request:{request}")).fetch_one(&state.db).await.unwrap();
        assert_eq!(expected.as_array().unwrap().len(), 2);
        assert_eq!(expected[0]["number"], 1);
        assert_eq!(expected[1]["number"], 3);
        originals.push((source.join("episode.mp4"), std::path::PathBuf::from(path)));
    }
    let (source, destination) = &originals[0];
    tokio::fs::remove_file(destination).await.unwrap();
    jobs::scan_library(state, library).await.unwrap();
    queued::run(state, &format!("request-coverage:{library}")).await;
    let missing = api.get(&format!("/api/v1/requests/{request}")).await;
    assert_eq!(missing["request"]["status"], "needs_attention");
    assert_eq!(missing["episodes"][0]["available"], false);
    assert_eq!(missing["episodes"][1]["available"], true);
    video(state, destination, "green").await;
    jobs::scan_library(state, library).await.unwrap();
    queued::run(state, &format!("request-coverage:{library}")).await;
    let replaced = api.get(&format!("/api/v1/requests/{request}")).await;
    assert_eq!(replaced["request"]["status"], "needs_attention");
    assert_eq!(replaced["episodes"][0]["available"], false);
    tokio::fs::copy(source, destination).await.unwrap();
    jobs::scan_library(state, library).await.unwrap();
    queued::run(state, &format!("request-coverage:{library}")).await;
    let recovered = api.get(&format!("/api/v1/requests/{request}")).await;
    assert_eq!(recovered["request"]["status"], "available");
    assert!(
        recovered["episodes"]
            .as_array()
            .unwrap()
            .iter()
            .all(|episode| episode["available"] == true)
    );
}
