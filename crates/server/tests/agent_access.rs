#[path = "support/pairing.rs"]
#[allow(dead_code)]
mod fixture;

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use fixture::{Actor, Fixture, response_json};
use futures_util::FutureExt;
use reqwest::{Client, Method, Response, header, redirect::Policy};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use uuid::Uuid;

const REDIRECT: &str = "http://127.0.0.1:43110/callback";
const PROTOCOL: &str = "2026-07-28";

async fn mcp(fixture: &Fixture, token: Option<&str>, method: &str, mut params: Value) -> Response {
    params["_meta"] = json!({
        "io.modelcontextprotocol/protocolVersion": PROTOCOL,
        "io.modelcontextprotocol/clientInfo": { "name": "agent-access-test", "version": "1.0.0" },
        "io.modelcontextprotocol/clientCapabilities": {}
    });
    let mut request = fixture
        .client
        .post(format!("{}/mcp", fixture.origin))
        .header(header::ACCEPT, "application/json, text/event-stream")
        .header("mcp-protocol-version", PROTOCOL)
        .header("mcp-method", method)
        .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }));
    if let Some(name) = params.get("name").and_then(Value::as_str) {
        request = request.header("mcp-name", name);
    }
    if let Some(token) = token {
        request = request.bearer_auth(token);
    }
    request.send().await.unwrap()
}

async fn mcp_result(fixture: &Fixture, token: &str, method: &str, params: Value) -> Value {
    let message = response_json(mcp(fixture, Some(token), method, params).await, 200).await;
    message
        .get("result")
        .cloned()
        .unwrap_or_else(|| panic!("{method} failed: {message}"))
}

fn tool_names(list: &Value) -> Vec<&str> {
    list["tools"]
        .as_array()
        .unwrap()
        .iter()
        .map(|tool| tool["name"].as_str().unwrap())
        .collect()
}

fn query(location: &str, key: &str) -> String {
    url::Url::parse(location)
        .unwrap()
        .query_pairs()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value.into_owned())
        .unwrap_or_else(|| panic!("{key} missing in {location}"))
}

fn location(response: &Response) -> String {
    response.headers()[header::LOCATION]
        .to_str()
        .unwrap()
        .to_owned()
}

async fn sign_in_agent(fixture: &Fixture, owner: &Actor) -> Value {
    let redirects = Client::builder().redirect(Policy::none()).build().unwrap();
    let client = response_json(
        fixture
            .request(
                Method::POST,
                "/oauth/register",
                None,
                json!({"client_name": "Test Agent", "application_type": "native", "redirect_uris": [REDIRECT], "token_endpoint_auth_method": "none"}),
            )
            .await,
        201,
    )
    .await;
    let client_id = client["client_id"].as_str().unwrap().to_owned();
    let verifier = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let resource = format!("{}/mcp", fixture.origin);
    let authorize = redirects
        .get(format!("{}/oauth/authorize", fixture.origin))
        .query(&[
            ("response_type", "code"),
            ("client_id", &client_id),
            ("redirect_uri", REDIRECT),
            ("state", "s1"),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
            ("resource", &resource),
            ("scope", "mcp:read mcp:write"),
        ])
        .send()
        .await
        .unwrap();
    assert_eq!(authorize.status(), 302);
    let consent = location(&authorize);
    assert!(consent.starts_with(&format!("{}/oauth/consent?", fixture.origin)));
    let request = query(&consent, "request");
    let anonymous = fixture
        .client
        .get(format!("{}/oauth/consent/details", fixture.origin))
        .query(&[("request", &request)])
        .send()
        .await
        .unwrap();
    assert_eq!(anonymous.status(), 401);
    let details = response_json(
        owner
            .browser
            .sign(
                fixture
                    .client
                    .get(format!("{}/oauth/consent/details", fixture.origin))
                    .query(&[("request", &request)]),
            )
            .send()
            .await
            .unwrap(),
        200,
    )
    .await;
    assert_eq!(details["state"], "ready");
    assert_eq!(details["clientName"], "Test Agent");
    assert_eq!(details["scopes"], json!(["mcp:read", "mcp:write"]));
    let form = [
        ("request", request.as_str()),
        ("csrf", details["csrf"].as_str().unwrap()),
        ("decision", "allow"),
        ("scope", "mcp:read"),
        ("scope", "mcp:write"),
    ];
    let foreign = redirects
        .post(format!("{}/oauth/consent", fixture.origin))
        .header(header::COOKIE, &owner.browser.cookie)
        .header(header::ORIGIN, "https://attacker.example")
        .form(&form)
        .send()
        .await
        .unwrap();
    assert_eq!(foreign.status(), 403);
    let approved = owner
        .browser
        .sign(redirects.post(format!("{}/oauth/consent", fixture.origin)))
        .form(&form)
        .send()
        .await
        .unwrap();
    assert!(approved.status().is_redirection());
    let callback = location(&approved);
    assert!(callback.starts_with(REDIRECT));
    assert_eq!(query(&callback, "state"), "s1");
    response_json(
        fixture
            .client
            .post(format!("{}/oauth/token", fixture.origin))
            .form(&[
                ("grant_type", "authorization_code"),
                ("client_id", client_id.as_str()),
                ("redirect_uri", REDIRECT),
                ("code", query(&callback, "code").as_str()),
                ("code_verifier", verifier.as_str()),
                ("resource", resource.as_str()),
            ])
            .send()
            .await
            .unwrap(),
        200,
    )
    .await
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn agents_sign_in_with_the_household_account_and_lose_access_when_revoked() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("agent-owner", true, true).await;
        let resource = response_json(
            fixture
                .request(
                    Method::GET,
                    "/.well-known/oauth-protected-resource/mcp",
                    None,
                    Value::Null,
                )
                .await,
            200,
        )
        .await;
        assert_eq!(resource["resource"], format!("{}/mcp", fixture.origin));
        assert_eq!(resource["authorization_servers"], json!([fixture.origin]));
        let metadata = response_json(
            fixture
                .request(
                    Method::GET,
                    "/.well-known/oauth-authorization-server",
                    None,
                    Value::Null,
                )
                .await,
            200,
        )
        .await;
        assert_eq!(
            metadata["registration_endpoint"],
            format!("{}/oauth/register", fixture.origin)
        );
        let anonymous = mcp(&fixture, None, "tools/list", json!({})).await;
        assert_eq!(anonymous.status(), 401);
        assert!(
            anonymous.headers()[header::WWW_AUTHENTICATE]
                .to_str()
                .unwrap()
                .contains("resource_metadata=")
        );

        let tokens = sign_in_agent(&fixture, &owner).await;
        let access = tokens["access_token"].as_str().unwrap();
        let list = mcp_result(&fixture, access, "tools/list", json!({})).await;
        let names = tool_names(&list);
        for tool in ["search_library", "discover_titles", "request_title", "control_playback"] {
            assert!(names.contains(&tool), "{tool} missing in {names:?}");
        }
        assert!(!names.contains(&"update_wanted_settings"), "{names:?}");
        let search = mcp_result(
            &fixture,
            access,
            "tools/call",
            json!({"name": "search_library", "arguments": {}}),
        )
        .await;
        assert_ne!(search["isError"], true, "{search}");
        let grant: String = sqlx::query_scalar(
            "SELECT grant_id FROM tool_call_audit WHERE tool='search_library' AND grant_id IS NOT NULL",
        )
        .fetch_one(&fixture.state.db)
        .await
        .unwrap();
        sqlx::query("INSERT INTO tool_call_audit(at,user_id,grant_id,tool,write,outcome,entity_ids,request_id) SELECT clock_timestamp()-make_interval(hours=>hours),$1,$2,'search_library',false,'success','{}','seeded' FROM unnest(ARRAY[72,1,1,1,1]) hours")
            .bind(owner.account)
            .bind(&grant)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let spike = mcp_result(
            &fixture,
            access,
            "tools/call",
            json!({"name": "search_library", "arguments": {}}),
        )
        .await;
        assert_ne!(spike["isError"], true, "{spike}");
        let records = response_json(
            fixture
                .browser_request(
                    Method::GET,
                    &format!("/api/v1/connected-apps/{grant}/audit-records"),
                    &owner,
                    Value::Null,
                )
                .await,
            200,
        )
        .await;
        let alerts: Vec<&Value> = records["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|record| &record["alerts"])
            .collect();
        assert_eq!(alerts.first(), Some(&&json!(["call_spike"])), "{records}");
        assert_eq!(alerts.last(), Some(&&json!(["first_call"])), "{records}");
        assert_eq!(alerts.len(), 7, "{records}");
        let settings_writes = mcp_result(
            &fixture,
            access,
            "tools/call",
            json!({"name": "search_operations", "arguments": {"query": "change wanted list settings", "effect": "write"}}),
        )
        .await;
        assert!(
            settings_writes["structuredContent"]["items"]
                .as_array()
                .unwrap()
                .iter()
                .all(|item| item["name"] != "update_wanted_settings"),
            "{settings_writes}"
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>(
                "SELECT count(*) FROM sessions WHERE agent_grant IS NOT NULL AND account_id=$1 AND NOT revoked"
            )
            .bind(owner.account)
            .fetch_one(&fixture.state.db)
            .await
            .unwrap(),
            1
        );
        assert!(
            sqlx::query_scalar::<_, i64>("SELECT count(*) FROM tool_call_audit")
                .fetch_one(&fixture.state.db)
                .await
                .unwrap()
                > 0
        );
        let devices = response_json(
            fixture
                .browser_request(Method::GET, "/api/v1/devices", &owner, Value::Null)
                .await,
            200,
        )
        .await;
        assert!(
            devices["items"]
                .as_array()
                .unwrap()
                .iter()
                .all(|device| device["name"] != "Agent")
        );

        let apps = response_json(
            owner
                .browser
                .sign(
                    fixture
                        .client
                        .get(format!("{}/auth/connected-apps", fixture.origin)),
                )
                .send()
                .await
                .unwrap(),
            200,
        )
        .await;
        let app = apps
            .as_object()
            .unwrap()
            .values()
            .filter_map(Value::as_array)
            .flatten()
            .find(|app| app["name"] == "Test Agent")
            .unwrap_or_else(|| panic!("Test Agent missing in {apps}"))
            .clone();
        let revoked = owner
            .browser
            .sign(fixture.client.delete(format!(
                "{}/auth/connected-apps/{}/{}",
                fixture.origin,
                app["kind"].as_str().unwrap(),
                app["id"].as_str().unwrap()
            )))
            .send()
            .await
            .unwrap();
        assert!(revoked.status().is_success(), "{}", revoked.status());
        assert_eq!(
            mcp(&fixture, Some(access), "tools/list", json!({}))
                .await
                .status(),
            401
        );
        assert_eq!(
            sqlx::query_scalar::<_, i64>(
                "SELECT count(*) FROM sessions WHERE agent_grant IS NOT NULL AND NOT revoked"
            )
            .fetch_one(&fixture.state.db)
            .await
            .unwrap(),
            0
        );
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn access_tokens_carry_their_scopes_and_need_an_approved_grown_up() {
    let fixture = Fixture::new().await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = fixture.actor("token-owner", true, true).await;
        let child = fixture.actor("token-child", false, false).await;
        sqlx::query("UPDATE accounts SET child=true,birth_year=2016 WHERE id=$1")
            .bind(child.account)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let input = |scopes: Value, days: i64| {
            json!({
                "name": "Scripts",
                "scopes": scopes,
                "expiresAt": (chrono::Utc::now() + chrono::Duration::days(days)).to_rfc3339(),
            })
        };
        let refused = fixture
            .browser_request(
                Method::POST,
                "/api/v1/access-tokens",
                &child,
                input(json!(["mcp:read"]), 30),
            )
            .await;
        assert_eq!(refused.status(), 403);
        let on_device = fixture
            .request(
                Method::POST,
                "/api/v1/access-tokens",
                Some(&owner.token),
                input(json!(["mcp:read"]), 30),
            )
            .await;
        assert_eq!(on_device.status(), 201);
        sqlx::query("UPDATE sessions SET settings_until=NULL WHERE id=$1")
            .bind(owner.session)
            .execute(&fixture.state.db)
            .await
            .unwrap();
        let unapproved = fixture
            .request(
                Method::POST,
                "/api/v1/access-tokens",
                Some(&owner.token),
                input(json!(["mcp:read"]), 30),
            )
            .await;
        assert_eq!(unapproved.status(), 403);
        let too_long = fixture
            .browser_request(
                Method::POST,
                "/api/v1/access-tokens",
                &owner,
                input(json!(["mcp:read"]), 400),
            )
            .await;
        assert_eq!(too_long.status(), 422);
        let created = fixture
            .browser_request(
                Method::POST,
                "/api/v1/access-tokens",
                &owner,
                input(json!(["mcp:read"]), 30),
            )
            .await;
        assert_eq!(created.status(), 201);
        let path = location(&created);
        let created = response_json(created, 201).await;
        assert_eq!(
            path,
            format!(
                "/auth/connected-apps/personal_access_token/{}",
                created["id"].as_str().unwrap()
            )
        );
        assert_eq!(created["scopes"], json!(["mcp:read"]));
        let token = created["token"].as_str().unwrap();
        let list = mcp_result(&fixture, token, "tools/list", json!({})).await;
        let names = tool_names(&list);
        assert!(names.contains(&"search_library"));
        assert!(!names.contains(&"request_title"), "{names:?}");
        let me = response_json(
            fixture
                .request(Method::GET, "/api/v1/me", Some(token), Value::Null)
                .await,
            200,
        )
        .await;
        assert_eq!(me["accountId"], json!(owner.account));
        let write = fixture
            .request(
                Method::POST,
                "/api/v1/watchlist-items",
                Some(token),
                json!({"saved": true, "target": {"type": "movie", "id": Uuid::new_v4()}}),
            )
            .await;
        assert_eq!(write.status(), 403);
    })
    .catch_unwind()
    .await;
    fixture.finish(outcome).await;
}
