use futures_util::FutureExt;
use media_server::{
    AppState,
    auth::{self, AccountInput},
    config::Config,
    jobs,
};
use reqwest::{Client, Method, Response, header};
use serde_json::{Value, json};
use std::{io::Write, path::Path};
use uuid::Uuid;

async fn request(origin: &str, token: &str, method: Method, route: &str, body: Value) -> Response {
    let builder = Client::new()
        .request(method, format!("{origin}{route}"))
        .bearer_auth(token);
    let builder = if body.is_null() {
        builder
    } else {
        builder.json(&body)
    };
    builder.send().await.unwrap()
}

async fn value(origin: &str, token: &str, route: &str) -> Value {
    let response = request(origin, token, Method::GET, route, Value::Null).await;
    assert_eq!(response.status(), 200, "{route}");
    response.json().await.unwrap()
}

async fn image(state: &AppState, path: &Path, color: &str) -> Vec<u8> {
    assert!(
        tokio::process::Command::new(&state.config.ffmpeg)
            .args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i"
            ])
            .arg(format!("color=c={color}:s=600x900"))
            .args(["-frames:v", "1", "-threads", "2"])
            .arg(path)
            .status()
            .await
            .unwrap()
            .success()
    );
    tokio::fs::read(path).await.unwrap()
}

fn archive(path: &Path, entries: &[(&str, &[u8])]) {
    let mut writer = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let options =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for (name, bytes) in entries {
        writer.start_file(*name, options).unwrap();
        writer.write_all(bytes).unwrap();
    }
    writer.finish().unwrap();
}

fn epub(path: &Path, cover: &[u8], title: &str, language: &str) {
    let package = format!(
        r##"<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">urn:isbn:9780441172719</dc:identifier>
    <dc:title>{title}</dc:title>
    <dc:creator>Frank Herbert</dc:creator>
    <dc:description>A desert planet.</dc:description>
    <dc:language>{language}</dc:language>
    <dc:date>1965</dc:date>
    <dc:publisher>Chilton Books</dc:publisher>
    <dc:subject>Science Fiction</dc:subject>
    <meta property="belongs-to-collection" id="series">Dune Chronicles</meta>
    <meta refines="#series" property="group-position">1</meta>
  </metadata>
  <manifest>
    <item id="cover" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>
    <item id="one" href="one.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="one"/></spine>
</package>"##
    );
    archive(
        path,
        &[
            ("mimetype", b"application/epub+zip"),
            ("META-INF/container.xml", br#"<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>"#),
            ("OEBPS/content.opf", package.as_bytes()),
            ("OEBPS/cover.jpg", cover),
            ("OEBPS/one.xhtml", br#"<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><p>Arrakis.</p></body></html>"#),
        ],
    );
}

async fn session(state: &AppState, name: &str, admin: bool) -> String {
    let account = auth::insert_account(
        state,
        AccountInput {
            name: None,
            child: false,
            birth_year: None,
            rating_offset: 0,
            username: name.into(),
            password: Uuid::new_v4().simple().to_string(),
            admin,
            adult: admin,
        },
    )
    .await
    .unwrap();
    let profile: Uuid = sqlx::query_scalar("SELECT id FROM profiles WHERE account_id=$1")
        .bind(account)
        .fetch_one(&state.db)
        .await
        .unwrap();
    auth::new_session(state, account, profile, "Books test", false)
        .await
        .unwrap()
        .0
}

#[tokio::test]
#[ignore = "Uses configured PostgreSQL, Redis, FFmpeg and 7-Zip with an isolated schema"]
async fn book_libraries_index_formats_series_pages_and_reading_progress() {
    dotenvy::dotenv().ok();
    let mut config = Config::load().unwrap();
    config.schema = format!("test_{}", Uuid::new_v4().simple());
    let schema = config.schema.clone();
    let directory = tempfile::tempdir().unwrap();
    config.data_root = directory.path().into();
    config.local_http = true;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let origin = format!("http://{}", listener.local_addr().unwrap());
    config.public_url = Some(origin.parse().unwrap());
    let state = media_server::connect(config, true).await.unwrap();
    let server =
        tokio::spawn(axum::serve(listener, media_server::router(state.clone())).into_future());
    let outcome = std::panic::AssertUnwindSafe(async {
        let owner = session(&state, "book-owner", true).await;
        let viewer = session(&state, "book-viewer", false).await;
        let books = directory.path().join("books");
        let dune = books.join("Frank Herbert").join("Dune (1965)");
        let manga = directory.path().join("manga").join("Akira");
        for folder in [&dune, &manga] {
            tokio::fs::create_dir_all(folder).await.unwrap();
        }
        let cover = image(&state, &directory.path().join("cover.jpg"), "navy").await;
        epub(&dune.join("Dune.epub"), &cover, "Dune", "en");
        epub(&dune.join("Der Wüstenplanet [de].epub"), &cover, "Der Wüstenplanet", "de");
        tokio::fs::write(
            dune.join("Dune.pdf"),
            b"%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [] /Count 412 >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF",
        )
        .await
        .unwrap();
        tokio::fs::write(
            books.join("Roadside Picnic.fb2"),
            "<?xml version=\"1.0\" encoding=\"utf-8\"?><FictionBook xmlns=\"http://www.gribuser.ru/xml/fictionbook/2.0\"><description><title-info><author><first-name>Arkady</first-name><last-name>Strugatsky</last-name></author><book-title>Roadside Picnic</book-title><lang>en</lang><date>1972</date></title-info></description><body><section><p>The Zone.</p></section></body></FictionBook>",
        )
        .await
        .unwrap();
        tokio::fs::write(books.join("Notes.docx"), b"PK").await.unwrap();
        let mut pages = Vec::new();
        for color in ["red", "green", "blue"] {
            pages.push(image(&state, &directory.path().join(format!("{color}.jpg")), color).await);
        }
        for volume in [1, 2] {
            let info = format!("<?xml version=\"1.0\"?><ComicInfo><Series>Akira</Series><Number>{volume}</Number><Writer>Katsuhiro Otomo</Writer><Manga>YesAndRightToLeft</Manga></ComicInfo>");
            archive(
                &manga.join(format!("Akira v0{volume}.cbz")),
                &[
                    ("ComicInfo.xml", info.as_bytes()),
                    ("10.jpg", &pages[2]),
                    ("2.jpg", &pages[1]),
                    ("1.jpg", &pages[0]),
                ],
            );
        }
        let response = request(
            &origin,
            &owner,
            Method::POST,
            "/api/v1/libraries",
            json!({"name":"Reading","folders":[{"kind":"book","path":books},{"kind":"manga","path":directory.path().join("manga")}]}),
        )
        .await;
        assert_eq!(response.status(), 200);
        let library: Uuid = response.json::<Value>().await.unwrap()["id"]
            .as_str()
            .unwrap()
            .parse()
            .unwrap();
        jobs::scan_library(&state, library).await.unwrap();

        let listed = value(&origin, &owner, "/api/v1/books?sort=title").await;
        let titles: Vec<&str> = listed["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|book| book["title"].as_str().unwrap())
            .collect();
        assert_eq!(titles.len(), 5, "{listed}");
        let find = |title: &str| {
            listed["items"]
                .as_array()
                .unwrap()
                .iter()
                .find(|book| book["title"] == title)
                .cloned()
                .unwrap_or_else(|| panic!("{title} missing from {listed}"))
        };
        let dune_book = find("Dune");
        assert_eq!(dune_book["authors"], json!(["Frank Herbert"]));
        assert_eq!(dune_book["series"], "Dune Chronicles");
        assert_eq!(dune_book["year"], 1965);
        assert_eq!(dune_book["category"], "book");
        let mut formats: Vec<&str> = dune_book["formats"]
            .as_array()
            .unwrap()
            .iter()
            .map(|format| format.as_str().unwrap())
            .collect();
        formats.sort();
        assert_eq!(formats, ["epub", "pdf"]);
        assert_eq!(dune_book["languages"], json!(["de", "en"]));
        let german = value(&origin, &owner, "/api/v1/books?language=de").await;
        assert_eq!(german["items"].as_array().unwrap().len(), 1);
        assert_eq!(german["items"][0]["title"], "Dune");
        for (route, expected) in [
            ("/api/v1/books?publisher=chilton%20books", "Dune"),
            ("/api/v1/books?year=1972", "Roadside Picnic"),
        ] {
            let found = value(&origin, &owner, route).await;
            assert_eq!(found["items"].as_array().unwrap().len(), 1, "{route}");
            assert_eq!(found["items"][0]["title"], expected, "{route}");
        }
        assert_eq!(
            request(&origin, &owner, Method::GET, "/api/v1/books?year=0", Value::Null)
                .await
                .status(),
            400
        );
        assert!(dune_book["artwork"]["fingerprint"].is_string());
        assert_eq!(find("Roadside Picnic")["authors"], json!(["Arkady Strugatsky"]));
        let first = listed["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|book| book["series"] == "Akira" && book["volume"] == 1.0)
            .cloned()
            .unwrap();
        assert_eq!(first["category"], "manga");
        assert!(first["artwork"]["fingerprint"].is_string());

        let paged = value(&origin, &owner, "/api/v1/books?sort=title&limit=2").await;
        let cursor = paged["next_cursor"].as_str().unwrap();
        let rest = value(&origin, &owner, &format!("/api/v1/books?sort=title&limit=10&cursor={cursor}")).await;
        assert_eq!(rest["items"].as_array().unwrap().len(), 3);

        let mangas = value(&origin, &owner, "/api/v1/books?category=manga&sort=series").await;
        let volumes: Vec<f64> = mangas["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|book| book["volume"].as_f64().unwrap())
            .collect();
        assert_eq!(volumes, [1.0, 2.0]);
        let series = value(&origin, &owner, "/api/v1/books/series?category=manga").await;
        assert_eq!(series["items"][0]["name"], "Akira");
        assert_eq!(series["items"][0]["volumes"], 2);
        assert_eq!(series["items"][0]["first_id"], first["id"]);
        let facets = value(&origin, &owner, "/api/v1/books/facets").await;
        assert_eq!(
            facets["categories"],
            json!([{"category":"book","count":3},{"category":"manga","count":2}])
        );
        assert!(facets["authors"].as_array().unwrap().contains(&json!("Katsuhiro Otomo")));
        let searched = value(&origin, &owner, "/api/v1/books?query=herbert").await;
        assert_eq!(searched["items"][0]["title"], "Dune");

        let id = dune_book["id"].as_str().unwrap();
        let detail = value(&origin, &owner, &format!("/api/v1/books/{id}")).await;
        assert_eq!(detail["overview"], "A desert planet.");
        assert_eq!(detail["isbn"], "9780441172719");
        assert_eq!(detail["files"][0]["format"], "epub");
        assert_eq!(detail["files"][0]["reader"], "reflowable");
        assert_eq!(detail["files"][0]["language"], "de");
        assert_eq!(detail["files"][1]["language"], "en");
        assert_eq!(detail["files"][2]["format"], "pdf");
        assert_eq!(detail["files"][2]["pages"], 412);
        assert_eq!(detail["right_to_left"], false);
        let file = detail["files"][1]["id"].as_str().unwrap();
        let text = value(&origin, &owner, &format!("/api/v1/books/{id}/files/{file}/text")).await;
        assert_eq!(text["sections"][0]["blocks"][0]["text"], "Arrakis.");
        let route = format!("/api/v1/books/{id}/files/{file}");
        let whole = request(&origin, &owner, Method::GET, &route, Value::Null).await;
        assert_eq!(whole.status(), 200);
        assert_eq!(whole.headers()[header::CONTENT_TYPE], "application/epub+zip");
        let size = whole.bytes().await.unwrap().len();
        let partial = Client::new()
            .get(format!("{origin}{route}"))
            .bearer_auth(&owner)
            .header(header::RANGE, "bytes=0-3")
            .send()
            .await
            .unwrap();
        assert_eq!(partial.status(), 206);
        assert_eq!(&partial.bytes().await.unwrap()[..], b"PK\x03\x04");
        let download = request(&origin, &owner, Method::GET, &format!("{route}?download=true"), Value::Null).await;
        assert_eq!(
            download.headers()[header::CONTENT_DISPOSITION],
            "attachment; filename=\"Dune.epub\"; filename*=UTF-8''Dune.epub"
        );
        assert_eq!(download.bytes().await.unwrap().len(), size);

        let comic = value(&origin, &owner, &format!("/api/v1/books/{}", first["id"].as_str().unwrap())).await;
        assert_eq!(comic["right_to_left"], true);
        assert_eq!(comic["files"][0]["reader"], "pages");
        assert_eq!(comic["files"][0]["pages"], 3);
        assert_eq!(comic["volumes"].as_array().unwrap().len(), 2);
        let pages_route = format!(
            "/api/v1/books/{}/files/{}/pages",
            first["id"].as_str().unwrap(),
            comic["files"][0]["id"].as_str().unwrap()
        );
        let page = request(&origin, &owner, Method::GET, &format!("{pages_route}/1"), Value::Null).await;
        assert_eq!(page.status(), 200);
        assert_eq!(page.headers()[header::CONTENT_TYPE], "image/jpeg");
        let etag = page.headers()[header::ETAG].clone();
        assert_eq!(page.bytes().await.unwrap(), pages[1]);
        let cached = Client::new()
            .get(format!("{origin}{pages_route}/1"))
            .bearer_auth(&owner)
            .header(header::IF_NONE_MATCH, etag)
            .send()
            .await
            .unwrap();
        assert_eq!(cached.status(), 304);
        assert_eq!(
            request(&origin, &owner, Method::GET, &format!("{pages_route}/3"), Value::Null)
                .await
                .status(),
            404
        );

        let saved = request(
            &origin,
            &owner,
            Method::PUT,
            &format!("/api/v1/books/{id}/progress"),
            json!({"file_id":file,"locator":"epubcfi(/6/2!/4/2)","fraction":0.25,"finished":false}),
        )
        .await;
        assert_eq!(saved.status(), 200);
        let reading = value(&origin, &owner, "/api/v1/books?status=in_progress&sort=recent").await;
        assert_eq!(reading["items"].as_array().unwrap().len(), 1);
        assert_eq!(reading["items"][0]["progress"]["fraction"], 0.25);
        assert_eq!(reading["items"][0]["progress"]["file_id"], file);
        let finished = request(&origin, &owner, Method::PUT, &format!("/api/v1/books/{id}/progress"), json!({"locator":"","fraction":1.0,"finished":true}))
            .await
            .json::<Value>()
            .await
            .unwrap();
        assert_eq!(finished["file_id"], file);
        assert_eq!(
            request(&origin, &owner, Method::PUT, &format!("/api/v1/books/{id}/progress"), json!({"file_id":comic["files"][0]["id"],"locator":"","fraction":0.5,"finished":false}))
                .await
                .status(),
            404
        );
        assert_eq!(
            request(&origin, &owner, Method::PUT, &format!("/api/v1/books/{id}/progress"), json!({"locator":"x","fraction":1.5,"finished":false}))
                .await
                .status(),
            400
        );
        assert_eq!(
            request(&origin, &owner, Method::DELETE, &format!("/api/v1/books/{id}/progress"), Value::Null)
                .await
                .status(),
            204
        );
        let unread = value(&origin, &owner, "/api/v1/books?status=unwatched").await;
        assert_eq!(unread["items"].as_array().unwrap().len(), 5);

        assert_eq!(
            request(&origin, &viewer, Method::GET, &format!("/api/v1/books/{id}"), Value::Null)
                .await
                .status(),
            404
        );
        assert_eq!(
            request(&origin, &viewer, Method::GET, &route, Value::Null)
                .await
                .status(),
            404
        );
        assert!(value(&origin, &viewer, "/api/v1/books").await["items"]
            .as_array()
            .unwrap()
            .is_empty());

        tokio::fs::write(dune.join("Dune.epub"), b"replaced").await.unwrap();
        assert_eq!(
            request(&origin, &owner, Method::GET, &route, Value::Null)
                .await
                .status(),
            409
        );
        tokio::fs::remove_file(dune.join("Dune.pdf")).await.unwrap();
        tokio::fs::remove_file(dune.join("Dune.epub")).await.unwrap();
        jobs::scan_library(&state, library).await.unwrap();
        let remaining = value(&origin, &owner, "/api/v1/books?available=true").await;
        assert_eq!(remaining["items"].as_array().unwrap().len(), 5);
        let german = value(&origin, &owner, "/api/v1/books?language=de").await;
        assert_eq!(german["items"][0]["title"], "Der Wüstenplanet");
        assert_eq!(german["items"][0]["languages"], json!(["de"]));

        let wanted = |languages: Value| {
            request(
                &origin,
                &owner,
                Method::POST,
                "/api/v1/requests",
                json!({"kind":"book","title":"Solaris","scope":{"type":"title"},"languages":languages}),
            )
        };
        let first: Value = wanted(json!(["de"])).await.json().await.unwrap();
        let second: Value = wanted(json!(["en", "de"])).await.json().await.unwrap();
        assert_eq!(first["id"], second["id"]);
        let requested = value(&origin, &owner, &format!("/api/v1/requests/{}", first["id"].as_str().unwrap())).await;
        assert_eq!(requested["request"]["languages"], json!(["de", "en"]));
        for (kind, languages) in [("movie", json!(["de"])), ("book", json!(["deu"]))] {
            let refused = request(
                &origin,
                &owner,
                Method::POST,
                "/api/v1/requests",
                json!({"kind":kind,"title":"Solaris","scope":{"type":"title"},"languages":languages}),
            )
            .await;
            assert_eq!(refused.status(), 400);
            assert_eq!(refused.json::<Value>().await.unwrap()["error"], "invalid_request_languages");
        }
    })
    .catch_unwind()
    .await;
    server.abort();
    sqlx::query(sqlx::AssertSqlSafe(format!("DROP SCHEMA {schema} CASCADE")))
        .execute(&state.db)
        .await
        .unwrap();
    state.db.close().await;
    if let Err(panic) = outcome {
        std::panic::resume_unwind(panic);
    }
}
