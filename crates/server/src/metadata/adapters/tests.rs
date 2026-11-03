use super::*;
use reqwest::{Method, Request, header::AUTHORIZATION};
use serde_json::json;
use std::collections::BTreeMap;

const API_KEY: &str = "0123456789abcdef0123456789ABCDEF";
const TOKEN: &str = "synthetic-access-token";

fn context<'a>(client: &'a Client, credential: &'a str, options: &'a Value) -> RequestContext<'a> {
    RequestContext {
        client,
        url: Url::parse("https://metadata.example.test/base?existing=kept").unwrap(),
        credential,
        options,
    }
}

fn input(entity: &str) -> SearchQuery<'_> {
    SearchQuery {
        entity,
        query: "A & B",
        locale: "de-DE",
        page: 3,
    }
}

fn reference(entity: &str) -> Reference {
    Reference {
        entity: entity.into(),
        id: "42".into(),
        locale: "de-DE".into(),
    }
}

fn query(request: &Request) -> BTreeMap<String, String> {
    request.url().query_pairs().into_owned().collect()
}

#[test]
fn registry_resolves_supported_providers() {
    assert!(resolve("tmdb").unwrap().requires_credential());
    assert!(!resolve("musicbrainz").unwrap().requires_credential());
    assert!(!resolve("anilist").unwrap().requires_credential());
    assert!(resolve("unknown").is_none());
}

#[test]
fn tmdb_api_key_auth_preserves_request_parameters() {
    let provider = resolve("tmdb").unwrap();
    let client = Client::new();
    let options = json!({});
    let fetch = provider
        .fetch(context(&client, API_KEY, &options), &reference("tv"))
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(fetch.url().path(), "/3/tv/42");
    assert_eq!(
        query(&fetch),
        BTreeMap::from([
            ("existing".into(), "kept".into()),
            ("api_key".into(), API_KEY.into()),
            ("language".into(), "de-DE".into()),
            (
                "append_to_response".into(),
                "external_ids,alternative_titles,translations".into(),
            ),
        ])
    );
    let search = provider
        .search(context(&client, API_KEY, &options), input("movie"))
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(search.url().path(), "/3/search/movie");
    assert_eq!(
        query(&search),
        BTreeMap::from([
            ("existing".into(), "kept".into()),
            ("api_key".into(), API_KEY.into()),
            ("query".into(), "A & B".into()),
            ("language".into(), "de-DE".into()),
            ("include_adult".into(), "false".into()),
            ("page".into(), "3".into()),
        ])
    );
    let health = provider
        .health(context(&client, API_KEY, &options))
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(health.url().path(), "/3/configuration");
    assert_eq!(query(&health)["api_key"], API_KEY);
    for request in [&fetch, &search, &health] {
        assert_eq!(request.method(), Method::GET);
        assert!(!request.headers().contains_key(AUTHORIZATION));
    }
}

#[test]
fn tmdb_tokens_use_bearer_auth_for_each_operation() {
    let provider = resolve("tmdb").unwrap();
    let client = Client::new();
    let options = json!({});
    for credential in [TOKEN, "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz"] {
        let requests = [
            provider.fetch(context(&client, credential, &options), &reference("movie")),
            provider.search(context(&client, credential, &options), input("tv")),
            provider.health(context(&client, credential, &options)),
        ];
        for request in requests {
            let request = request.unwrap().build().unwrap();
            assert_eq!(
                request.headers()[AUTHORIZATION].to_str().unwrap(),
                format!("Bearer {credential}")
            );
            assert!(!query(&request).contains_key("api_key"));
            assert!(!request.url().as_str().contains(credential));
            assert_eq!(query(&request)["existing"], "kept");
        }
    }
}

#[test]
fn tmdb_auth_rejects_empty_credentials_and_stays_request_local() {
    let client = Client::new();
    for credential in ["", "   "] {
        let error = authenticate_tmdb(
            client.get("https://metadata.example.test/3/configuration"),
            credential,
        )
        .err()
        .unwrap();
        assert_eq!(error.1, "provider_credentials_required");
    }
    let _metadata = authenticate_tmdb(
        client.get("https://metadata.example.test/3/configuration"),
        API_KEY,
    )
    .unwrap()
    .build()
    .unwrap();
    let image = client
        .get("https://images.example.test/w500/poster.jpg")
        .build()
        .unwrap();
    assert!(image.url().query().is_none());
    assert!(!image.headers().contains_key(AUTHORIZATION));
}

#[test]
fn musicbrainz_preserves_contact_includes_and_search_pagination() {
    let provider = resolve("musicbrainz").unwrap();
    let client = Client::new();
    let options = json!({"contact": "developer@example.test"});
    for (entity, includes) in [
        ("artist", "genres"),
        ("release", "artist-credits+genres+recordings+release-groups"),
        ("release-group", "artist-credits+genres"),
        ("recording", "artist-credits+genres"),
    ] {
        let mut reference = reference(entity);
        reference.id = "12345678-1234-4234-8234-123456789abc".into();
        let request = provider
            .fetch(context(&client, TOKEN, &options), &reference)
            .unwrap()
            .build()
            .unwrap();
        assert_eq!(
            request.url().path(),
            format!("/ws/2/{entity}/{}", reference.id)
        );
        assert_eq!(query(&request)["inc"], includes);
        assert_eq!(query(&request)["fmt"], "json");
        assert_eq!(
            request.headers()["User-Agent"],
            "Foxytail/0.1 (developer@example.test)"
        );
        assert!(!request.headers().contains_key(AUTHORIZATION));
    }
    let search = provider
        .search(context(&client, TOKEN, &options), input("recording"))
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(search.url().path(), "/ws/2/recording/");
    assert_eq!(query(&search)["offset"], "50");
    assert_eq!(query(&search)["limit"], "25");
    assert_eq!(query(&search)["dismax"], "true");
    assert_eq!(query(&search)["query"], "A & B");
    let health = provider
        .health(context(&client, TOKEN, &options))
        .unwrap()
        .build()
        .unwrap();
    assert_eq!(health.url().path(), "/ws/2/genre/all");
    assert_eq!(query(&health)["limit"], "1");
    let error = provider
        .health(context(&client, "", &json!({})))
        .err()
        .unwrap();
    assert_eq!(error.1, "provider_contact_required");
}

#[test]
fn anilist_preserves_graphql_requests_without_credentials() {
    let provider = resolve("anilist").unwrap();
    let client = Client::new();
    let options = json!({});
    let fetch = provider
        .fetch(context(&client, TOKEN, &options), &reference("media"))
        .unwrap()
        .build()
        .unwrap();
    let search = provider
        .search(context(&client, TOKEN, &options), input("media"))
        .unwrap()
        .build()
        .unwrap();
    let health = provider
        .health(context(&client, TOKEN, &options))
        .unwrap()
        .build()
        .unwrap();
    for request in [&fetch, &search, &health] {
        assert_eq!(request.method(), Method::POST);
        assert!(!request.headers().contains_key(AUTHORIZATION));
        assert_eq!(query(request)["existing"], "kept");
    }
    let body = |request: &Request| -> Value {
        serde_json::from_slice(request.body().unwrap().as_bytes().unwrap()).unwrap()
    };
    assert_eq!(body(&fetch)["variables"]["id"], 42);
    assert!(
        body(&fetch)["query"]
            .as_str()
            .unwrap()
            .contains("isAdult: false")
    );
    assert_eq!(
        body(&search)["variables"],
        json!({"search": "A & B", "page": 3})
    );
    assert_eq!(body(&health)["query"], "query { __typename }");
    let mut invalid = reference("media");
    invalid.id = "invalid".into();
    assert!(
        provider
            .fetch(context(&client, "", &options), &invalid)
            .is_err()
    );
}

#[test]
fn health_responses_require_provider_specific_shapes() {
    let tmdb = resolve("tmdb").unwrap();
    assert!(
        tmdb.healthy_response(
            &json!({"images": {"secure_base_url": "https://images.example.test/"}})
        )
    );
    assert!(
        !tmdb.healthy_response(
            &json!({"images": {"secure_base_url": "http://images.example.test/"}})
        )
    );
    let musicbrainz = resolve("musicbrainz").unwrap();
    assert!(musicbrainz.healthy_response(&json!({"genres": []})));
    assert!(!musicbrainz.healthy_response(&json!({})));
    let anilist = resolve("anilist").unwrap();
    assert!(anilist.healthy_response(&json!({"data": {"__typename": "Query"}})));
    assert!(!anilist.healthy_response(&json!({"data": {"__typename": "Query"}, "errors": []})));
}
