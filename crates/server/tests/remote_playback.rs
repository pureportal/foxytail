#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
};
use reqwest::{Client, Method};
use serde_json::{Value, json};
use uuid::Uuid;

struct Caller {
    client: Client,
    origin: String,
}

impl Caller {
    async fn expect(
        &self,
        token: &str,
        address: &str,
        method: Method,
        path: &str,
        body: Value,
        status: u16,
    ) -> Value {
        let mut request = self
            .client
            .request(method, format!("{}{path}", self.origin))
            .bearer_auth(token)
            .header("x-forwarded-for", address);
        if !body.is_null() {
            request = request.json(&body);
        }
        let response = request.send().await.unwrap();
        let code = response.status().as_u16();
        let text = response.text().await.unwrap();
        assert_eq!(code, status, "{path}: {text}");
        serde_json::from_str(&text).unwrap_or(Value::Null)
    }

    async fn receivers(&self, token: &str, address: &str) -> Vec<(String, bool)> {
        self.expect(
            token,
            address,
            Method::GET,
            "/api/v1/remote-receivers",
            Value::Null,
            200,
        )
        .await["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|receiver| {
                (
                    receiver["name"].as_str().unwrap().to_owned(),
                    receiver["local"].as_bool().unwrap(),
                )
            })
            .collect()
    }
}

async fn member(state: &AppState, username: &str, admin: bool) -> (Uuid, Uuid) {
    let account = auth::insert_account(
        state,
        AccountInput {
            name: username.into(),
            admin,
            adult: true,
            child: false,
            birth_year: None,
            rating_offset: 0,
        },
    )
    .await
    .unwrap();
    let profile = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    (account, profile)
}

async fn session(state: &AppState, member: (Uuid, Uuid), device: bool) -> (String, Uuid) {
    let (token, identity) = auth::new_session(state, member.0, member.1, "Session", device)
        .await
        .unwrap();
    (token, identity.session_id)
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL/Redis and an isolated schema"]
async fn televisions_receive_commands_only_from_permitted_senders() {
    dotenvy::dotenv().ok();
    let directory = tempfile::tempdir().unwrap();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    config.data_root = directory.path().into();
    config.local_http = true;
    let schema = config.schema.clone();
    let state = media_server::connect(config, true).await.unwrap();
    let (state, origin, task) = server::serve(state).await;
    let outcome = std::panic::AssertUnwindSafe(async {
        let caller = Caller {
            client: Client::new(),
            origin,
        };
        let owner = member(&state, "owner", true).await;
        let bea = member(&state, "bea", false).await;
        let cara = member(&state, "cara", false).await;
        let (owner_browser, _) = session(&state, owner, false).await;
        let (bea_browser, _) = session(&state, bea, false).await;
        let (cara_browser, _) = session(&state, cara, false).await;
        let (living_room, _) = session(&state, owner, true).await;
        let (bea_tv, _) = session(&state, bea, true).await;
        let (shared_tv, shared_session) = session(&state, owner, true).await;
        sqlx::query("UPDATE sessions SET shared=true WHERE id=$1")
            .bind(shared_session)
            .execute(&state.db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO shared_device_viewers(session_id,account_id) VALUES($1,$2)")
            .bind(shared_session)
            .bind(cara.0)
            .execute(&state.db)
            .await
            .unwrap();

        let denied = caller
            .expect(
                &owner_browser,
                "192.168.1.10",
                Method::POST,
                "/api/v1/remote-receivers",
                json!({"name":"Browser"}),
                403,
            )
            .await;
        assert_eq!(denied["reason"], "device_required");

        let listen = |token: String, name: &'static str, address: &'static str| {
            let client = caller.client.clone();
            let origin = caller.origin.clone();
            tokio::spawn(async move {
                client
                    .post(format!("{origin}/api/v1/remote-receivers"))
                    .bearer_auth(token)
                    .header("x-forwarded-for", address)
                    .json(&json!({ "name": name }))
                    .send()
                    .await
                    .unwrap()
                    .json::<Value>()
                    .await
                    .unwrap()
            })
        };
        let living_room_commands = listen(living_room.clone(), "Living room", "192.168.1.30");
        let bea_commands = listen(bea_tv.clone(), "Bedroom", "203.0.113.9");
        let shared_commands = listen(shared_tv.clone(), "Cabin", "198.51.100.20");
        tokio::time::sleep(std::time::Duration::from_millis(300)).await;

        assert_eq!(
            caller.receivers(&owner_browser, "192.168.1.10").await,
            [
                ("Living room".to_owned(), true),
                ("Bedroom".to_owned(), false),
                ("Cabin".to_owned(), false),
            ]
        );
        assert_eq!(
            caller.receivers(&bea_browser, "203.0.113.9").await,
            [("Bedroom".to_owned(), true)]
        );
        assert_eq!(
            caller.receivers(&cara_browser, "192.168.1.10").await,
            [("Cabin".to_owned(), false)]
        );

        let ids: Vec<String> = caller
            .expect(&owner_browser, "192.168.1.10", Method::GET, "/api/v1/remote-receivers", Value::Null, 200)
            .await["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|receiver| receiver["id"].as_str().unwrap().to_owned())
            .collect();
        let movie = Uuid::new_v4();
        let command = json!({"type":"movie","movieId":movie,"editionId":null,"fileId":null,"expectedFingerprint":null,"resume":true,"startPosition":null});
        let unavailable = caller
            .expect(
                &bea_browser,
                "203.0.113.9",
                Method::POST,
                &format!("/api/v1/remote-receivers/{}/commands", ids[0]),
                json!({ "command": command }),
                404,
            )
            .await;
        assert_eq!(unavailable["reason"], "receiver_unavailable");
        caller
            .expect(
                &owner_browser,
                "192.168.1.10",
                Method::POST,
                &format!("/api/v1/remote-receivers/{}/commands", ids[0]),
                json!({ "command": command }),
                200,
            )
            .await;
        caller
            .expect(
                &cara_browser,
                "192.168.1.10",
                Method::POST,
                &format!("/api/v1/remote-receivers/{}/commands", ids[2]),
                json!({"command":{"type":"stop"}}),
                200,
            )
            .await;
        caller
            .expect(
                &owner_browser,
                "192.168.1.10",
                Method::POST,
                &format!("/api/v1/remote-receivers/{}/commands", ids[2]),
                json!({"command":{"type":"music","items":[],"position":0}}),
                422,
            )
            .await;
        assert_eq!(
            living_room_commands.await.unwrap(),
            json!({ "commands": [command] })
        );
        assert_eq!(
            shared_commands.await.unwrap(),
            json!({ "commands": [{"type":"stop"}] })
        );
        assert_eq!(bea_commands.await.unwrap(), json!({ "commands": [] }));

        let playing = |item: Uuid, position: f64| {
            json!({"playback":{
                "itemId":item,"title":"Night Shift","subtitle":"Dawn","position":position,"duration":1000.,"paused":true,"volume":40,
                "audio":[{"id":"1","label":"German","selected":true}],"subtitles":[],"hasNext":true,"hasPrevious":false,
                "source":{"type":"item","itemId":item},
            }})
        };
        let report = async |body: Value, status: u16| {
            caller
                .expect(&living_room, "192.168.1.30", Method::PUT, "/api/v1/remote-receivers/playback", body, status)
                .await
        };
        let seen = async || -> Value {
            caller
                .expect(&owner_browser, "192.168.1.10", Method::GET, "/api/v1/remote-receivers", Value::Null, 200)
                .await["items"][0]["playback"]
                .clone()
        };
        let library = |protected: bool| {
            sqlx::query_scalar::<_, Uuid>("WITH l AS (INSERT INTO libraries(id,name,protected) VALUES(gen_random_uuid(),gen_random_uuid()::text,$1) RETURNING id) INSERT INTO items(id,library_id,kind,title,sort_title) SELECT gen_random_uuid(),id,'movie','Film','film' FROM l RETURNING id")
                .bind(protected)
                .fetch_one(&state.db)
        };
        let (open, hidden) = (library(false).await.unwrap(), library(true).await.unwrap());
        report(playing(open, 120.), 200).await;
        let playback = seen().await;
        assert_eq!((&playback["title"], &playback["position"], &playback["volume"]), (&json!("Night Shift"), &json!(120.), &json!(40)));
        report(playing(open, -1.), 422).await;
        report(playing(hidden, 5.), 200).await;
        assert_eq!(seen().await, Value::Null, "Protected playback stays private");
        report(json!({"playback":null}), 200).await;
        assert_eq!(seen().await, Value::Null);
        sqlx::query("UPDATE sessions SET revoked=true WHERE account_id=$1 AND device")
            .bind(bea.0)
            .execute(&state.db)
            .await
            .unwrap();
        assert!(caller.receivers(&bea_browser, "203.0.113.9").await.is_empty());
    })
    .catch_unwind()
    .await;
    drop(task);
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(error) = outcome {
        std::panic::resume_unwind(error);
    }
}
