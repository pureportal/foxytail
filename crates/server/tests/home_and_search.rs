#[path = "support/member.rs"]
mod member;
#[path = "support/server.rs"]
mod server;

use futures_util::FutureExt;
use media_server::{AppState, config::Config};
use member::Member;
use reqwest::Method;
use serde_json::{Value, json};
use uuid::Uuid;

async fn library(state: &AppState, protected: bool) -> Uuid {
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO libraries(id,name,protected) VALUES($1,$1::text,$2)")
        .bind(id)
        .bind(protected)
        .execute(&state.db)
        .await
        .unwrap();
    id
}

async fn movie(state: &AppState, library: Uuid, title: &str, tmdb: &str, known_as: &str) -> Uuid {
    let [item, movie, edition] = [Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4()];
    sqlx::query(
        "INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,'movie',$3,lower($3))",
    )
    .bind(item)
    .bind(library)
    .bind(title)
    .execute(&state.db)
    .await
    .unwrap();
    sqlx::query("INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe) VALUES(gen_random_uuid(),$1,$2,1,repeat('a',64),repeat('b',64),'{}')")
        .bind(item).bind(format!("{title}.mkv")).execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO movie_works(id,library_id,identity_key,title,sort_title,external_ids) VALUES($1,$2,$3,$3,lower($3),$4)")
        .bind(movie).bind(library).bind(title)
        .bind(json!({"tmdb:movie":{"id":tmdb,"entity":"movie","locale":"en-US"}}))
        .execute(&state.db).await.unwrap();
    sqlx::query("INSERT INTO movie_editions(id,movie_id,library_id,identity_key) VALUES($1,$2,$3,'default')")
        .bind(edition).bind(movie).bind(library).execute(&state.db).await.unwrap();
    sqlx::query(
        "INSERT INTO movie_items(item_id,library_id,movie_id,edition_id) VALUES($1,$2,$3,$4)",
    )
    .bind(item)
    .bind(library)
    .bind(movie)
    .bind(edition)
    .execute(&state.db)
    .await
    .unwrap();
    sqlx::query("INSERT INTO title_details(provider,entity,provider_id,details,search_names) VALUES('tmdb','movie',$1,'{}',search_text($2))")
        .bind(tmdb).bind(known_as).execute(&state.db).await.unwrap();
    movie
}

async fn credit(state: &AppState, tmdb: &str, position: i32, name: &str, role: &str) {
    sqlx::query("INSERT INTO title_people(entity,provider_id,position,name,search_name,role) VALUES('movie',$1,$2,$3,search_text($3),$4)")
        .bind(tmdb).bind(position).bind(name).bind(role).execute(&state.db).await.unwrap();
}

fn rows(layout: &Value) -> Vec<(String, bool)> {
    layout["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| {
            let name = row["name"].as_str().or(row["kind"].as_str()).unwrap();
            (name.to_owned(), row["hidden"].as_bool().unwrap())
        })
        .collect()
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL and Redis in an isolated schema"]
async fn home_rows_and_search_fit_each_person() {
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
        let mia = Member::join(&state, &origin, "mia", false).await;
        let tom = Member::join(&state, &origin, "tom", false).await;
        let movies = library(&state, false).await;
        let private = library(&state, true).await;
        let spirited = movie(&state, movies, "Spirited Away", "129", "Chihiros Reise ins Zauberland").await;
        movie(&state, movies, "Your Name.", "372058", "Kimi no Na wa.").await;
        movie(&state, movies, "Paddington 2", "346648", "").await;
        movie(&state, movies, "Amélie", "194", "Le Fabuleux Destin d'Amélie Poulain").await;
        movie(&state, private, "Secret Garden", "11236", "").await;
        credit(&state, "129", 0, "Rumi Hiiragi", "Chihiro").await;
        credit(&state, "129", 1, "Hayao Miyazaki", "Director").await;
        credit(&state, "129", 2, "Hayao Miyazaki", "Writer").await;
        credit(&state, "11236", 0, "Kate Maberly", "Mary").await;

        for (query, title) in [
            ("spirited", "Spirited Away"),
            ("spirted away", "Spirited Away"),
            ("spiritde", "Spirited Away"),
            ("chihiros reise", "Spirited Away"),
            ("spirited away 2001", "Spirited Away"),
            ("KIMI NO NA WA", "Your Name."),
            ("amelie", "Amélie"),
            ("your name", "Your Name."),
            ("padington 2", "Paddington 2"),
        ] {
            assert_eq!(mia.listed(&format!("/movies?query={query}"), "title").await, [title], "{query}");
            assert_eq!(
                mia.listed(&format!("/items?query={query}&groupTitles=true"), "title").await,
                [title],
                "{query}"
            );
        }
        for query in ["secret garden", "completely different", "your garden", "paddington 3"] {
            assert!(mia.listed(&format!("/movies?query={query}"), "title").await.is_empty());
        }

        assert_eq!(mia.listed("/people?query=miyasaki", "name").await, ["Hayao Miyazaki"]);
        for query in ["maberly", "hayao suzuki"] {
            assert!(mia.listed(&format!("/people?query={query}"), "name").await.is_empty());
        }
        let person = mia.get("/people/hayao%20miyazaki").await;
        assert_eq!(person["name"], "Hayao Miyazaki");
        assert_eq!(person["titles"].as_array().unwrap().len(), 1);
        assert_eq!(person["titles"][0]["id"], spirited.to_string());
        assert_eq!(person["titles"][0]["role"], "Director, Writer");
        mia.expect(Method::GET, "/people/Kate%20Maberly", Value::Null, 404).await;

        let initial = rows(&mia.get("/settings/home").await);
        assert_eq!(initial[0].0, "continue_watching");
        assert!(initial.iter().all(|(_, hidden)| !hidden));
        let collection = mia
            .expect(Method::POST, "/collections", json!({"libraryId":movies,"name":"Rainy days"}), 201)
            .await["id"]
            .clone();
        mia.expect(
            Method::PUT,
            "/settings/home",
            json!({"rows":[
                {"kind":"collection","collectionId":collection,"hidden":false},
                {"kind":"watchlist","collectionId":null,"hidden":false},
                {"kind":"music","collectionId":null,"hidden":true},
            ]}),
            200,
        )
        .await;
        let changed = rows(&mia.get("/settings/home").await);
        assert_eq!(
            changed[..3],
            [("Rainy days".into(), false), ("watchlist".into(), false), ("music".into(), true)]
        );
        assert_eq!(changed.len(), initial.len() + 1);
        assert_eq!(rows(&tom.get("/settings/home").await), initial);
        for invalid in [
            json!([{"kind":"collection","collectionId":collection,"hidden":false}]),
            json!([{"kind":"watchlist","collectionId":null,"hidden":false},{"kind":"watchlist","collectionId":null,"hidden":true}]),
        ] {
            let refused = tom.expect(Method::PUT, "/settings/home", json!({"rows":invalid}), 422).await;
            assert_eq!(refused["reason"], "invalid_home_layout");
        }

        let wanted = json!({"target":{"type":"movie","id":spirited},"saved":true});
        mia.expect(Method::POST, "/watchlist-items", wanted, 200).await;
        assert_eq!(
            mia.listed("/items?watchlist=true&sort=listed&groupTitles=true", "title").await,
            ["Spirited Away"]
        );
        assert!(tom.listed("/items?watchlist=true&sort=listed&groupTitles=true", "title").await.is_empty());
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
