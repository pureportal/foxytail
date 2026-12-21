use super::Browser;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    security,
};
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

pub(super) async fn verify(admin: &Browser, viewer: &Browser, state: &AppState) {
    let request = viewer
        .json(
            Method::POST,
            "/api/v1/requests",
            json!({"title":"Requested film","kind":"movie"}),
        )
        .await;
    assert_eq!(request["status"], "awaiting_approval");
    let request_path = format!("/api/v1/requests/{}", request["id"].as_str().unwrap());
    let duplicate = viewer
        .json(
            Method::POST,
            "/api/v1/requests",
            json!({"title":"  REQUESTED   FILM  ","kind":"movie"}),
        )
        .await;
    assert_eq!(duplicate["id"], request["id"]);
    let request_detail = viewer.json(Method::GET, &request_path, Value::Null).await;
    assert!(request_detail["request"].get("profile_id").is_none());
    assert_eq!(
        viewer
            .call(
                Method::POST,
                "/api/v1/requests",
                json!({"title":"Invalid","kind":"movie","provider":"tmdb"})
            )
            .await
            .status(),
        422
    );
    assert_eq!(
        viewer
            .call(Method::PATCH, &request_path, json!({"status":"monitoring"}))
            .await
            .status(),
        409
    );
    assert_eq!(
        admin
            .call(Method::PATCH, &request_path, json!({"status":"monitoring"}))
            .await
            .status(),
        204
    );
    let shared = admin
        .json(
            Method::POST,
            "/api/v1/requests",
            json!({"title":"Requested film","kind":"movie"}),
        )
        .await;
    assert_eq!(shared["id"], request["id"]);
    assert_eq!(shared["status"], "monitoring");
    assert_eq!(
        sqlx::query_scalar::<_, i64>("SELECT count(*) FROM request_interests WHERE request_id=$1")
            .bind(Uuid::parse_str(request["id"].as_str().unwrap()).unwrap())
            .fetch_one(&state.db)
            .await
            .unwrap(),
        2
    );
    let changed_count: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM events WHERE kind='request_changed' AND payload->>'request_id'=$1",
    )
    .bind(request["id"].as_str().unwrap())
    .fetch_one(&state.db)
    .await
    .unwrap();
    assert_eq!(changed_count, 1);
    assert_eq!(
        viewer
            .call(Method::PATCH, &request_path, json!({"status":"cancelled"}))
            .await
            .status(),
        204
    );
    assert_eq!(
        viewer
            .call(Method::GET, &request_path, Value::Null)
            .await
            .status(),
        404
    );
    assert_eq!(
        admin.json(Method::GET, &request_path, Value::Null).await["request"]["status"],
        "monitoring"
    );
    assert_eq!(
        admin
            .call(Method::PATCH, &request_path, json!({"status":"cancelled"}))
            .await
            .status(),
        204
    );
    assert_eq!(
        admin.json(Method::GET, &request_path, Value::Null).await["request"]["status"],
        "cancelled"
    );
    let replacement = viewer
        .json(
            Method::POST,
            "/api/v1/requests",
            json!({"title":"Requested film","kind":"movie"}),
        )
        .await;
    assert_ne!(replacement["id"], request["id"]);

    admin
        .json(
            Method::POST,
            "/api/v1/protected-libraries/unlock",
            json!({"pin":"12345678"}),
        )
        .await;
    let private = admin
        .json(
            Method::POST,
            "/api/v1/requests",
            json!({"title":"Private request","kind":"adult","protected":true}),
        )
        .await;
    let username = format!("adult-{}", Uuid::new_v4().simple());
    auth::insert_account(
        state,
        AccountInput {
            name: username.clone(),
            child: false,
            birth_year: None,
            rating_offset: 0,
            adult: true,
            admin: false,
        },
    )
    .await
    .unwrap();
    let other = Browser::login(state, &admin.origin, &username).await;
    assert_eq!(
        other
            .call(
                Method::PUT,
                "/api/v1/settings/protected-pin",
                json!({"pin":"87654321"})
            )
            .await
            .status(),
        200
    );
    other
        .json(
            Method::POST,
            "/api/v1/protected-libraries/unlock",
            json!({"pin":"87654321"}),
        )
        .await;
    let other_private = other
        .json(
            Method::POST,
            "/api/v1/requests",
            json!({"title":"Private request","kind":"adult","protected":true}),
        )
        .await;
    assert_ne!(private["id"], other_private["id"]);
    let integration_id = Uuid::new_v4();
    let provider_id = Uuid::new_v4();
    let encrypted_secret =
        security::encrypt("boundary-test-secret", &state.config.master_key).unwrap();
    for (id, kind) in [(integration_id, "sabnzbd"), (provider_id, "tmdb")] {
        sqlx::query("INSERT INTO integrations(id,kind,name,base_url,encrypted_secret) VALUES($1,$2,'Boundary test','http://127.0.0.1:1',$3)")
            .bind(id).bind(kind).bind(&encrypted_secret).execute(&state.db).await.unwrap();
    }
    let private_id = Uuid::parse_str(other_private["id"].as_str().unwrap()).unwrap();
    sqlx::query("UPDATE requests SET status='monitoring' WHERE id=$1")
        .bind(private_id)
        .execute(&state.db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO acquisitions(id,request_id,integration_id,fingerprint,download_id,status) VALUES($1,$2,$3,$4,'83d4c5e7-708f-49c5-b0ee-64d53564337c','submitted')")
        .bind(Uuid::new_v4()).bind(private_id).bind(integration_id).bind(Uuid::new_v4().to_string()).execute(&state.db).await.unwrap();
    let action_path = format!("/api/v1/integrations/{integration_id}/action");
    assert_eq!(
        admin
            .call(
                Method::POST,
                &action_path,
                json!({"action":"submit","requestId":private_id,"nzb":include_str!("../fixtures/valid.nzb")})
            )
            .await
            .status(),
        404
    );
    for action in ["pause", "resume", "cancel", "retry"] {
        assert_eq!(
            admin
                .call(
                    Method::POST,
                    &action_path,
                    json!({"action":action,"downloadId":"83d4c5e7-708f-49c5-b0ee-64d53564337c"})
                )
                .await
                .status(),
            404
        );
    }
    assert_eq!(
        admin
            .call(
                Method::POST,
                &action_path,
                json!({"action":"pause","downloadId":"83d4c5e7-708f-49c5-b0ee-64d53564337c,dc021f6e-baf0-4b49-86ea-957973f1347a"})
            )
            .await
            .status(),
        422
    );
    assert_eq!(
        admin
            .call(
                Method::POST,
                &action_path,
                json!({"action":"pause","downloadId":"all"})
            )
            .await
            .status(),
        422
    );
    assert_eq!(
        admin
            .call(
                Method::POST,
                &format!("/api/v1/integrations/{provider_id}/action"),
                json!({"action":"submit","requestId":private_id,"nzb":include_str!("../fixtures/valid.nzb")})
            )
            .await
            .status(),
        422
    );
    assert_eq!(
        sqlx::query_scalar::<_, String>("SELECT status FROM requests WHERE id=$1")
            .bind(private_id)
            .fetch_one(&state.db)
            .await
            .unwrap(),
        "monitoring"
    );
    assert_eq!(
        other
            .call(
                Method::GET,
                &format!("/api/v1/requests/{}", private["id"].as_str().unwrap()),
                Value::Null
            )
            .await
            .status(),
        404
    );
    assert_eq!(
        admin
            .call(
                Method::GET,
                &format!("/api/v1/requests/{}", other_private["id"].as_str().unwrap()),
                Value::Null
            )
            .await
            .status(),
        404
    );
    assert_eq!(
        other
            .call(Method::GET, &request_path, Value::Null)
            .await
            .status(),
        404
    );
    assert_eq!(
        admin
            .call(
                Method::POST,
                "/api/v1/protected-libraries/lock",
                Value::Null
            )
            .await
            .status(),
        200
    );
    assert_eq!(
        other
            .call(
                Method::POST,
                "/api/v1/protected-libraries/lock",
                Value::Null
            )
            .await
            .status(),
        200
    );
    assert_eq!(
        admin
            .call(
                Method::GET,
                &format!("/api/v1/requests/{}", private["id"].as_str().unwrap()),
                Value::Null
            )
            .await
            .status(),
        404
    );
}
