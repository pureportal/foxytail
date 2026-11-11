use super::{BookCategory, PAGE_SIZE};
use crate::metadata::{
    discover::{DiscoverItem, DiscoverQuery, List, Sort, text, total_pages},
    providers::Reference,
    transport,
};
use chrono::{Datelike, NaiveDate};
use serde_json::Value;

const FIELDS: &str =
    "key,title,author_name,first_publish_year,cover_i,ratings_average,ratings_count";
const RATED: &str = "ratings_count:[25 TO *]";
const RATED_VOTES: u64 = 5;

pub(super) const SUBJECTS: [(&str, &str); 16] = [
    ("fantasy", "Fantasy"),
    ("science_fiction", "Science fiction"),
    ("romance", "Romance"),
    ("mystery", "Mystery"),
    ("thriller", "Thriller"),
    ("horror", "Horror"),
    ("crime", "Crime"),
    ("adventure", "Adventure"),
    ("historical_fiction", "Historical fiction"),
    ("young_adult_fiction", "Young adult"),
    ("humor", "Humor"),
    ("poetry", "Poetry"),
    ("biography", "Biography"),
    ("history", "History"),
    ("science", "Science"),
    ("self-help", "Self-help"),
];

fn marc_language(language: &str) -> Result<&'static str, &'static str> {
    match language {
        "en" => Ok("eng"),
        "de" => Ok("ger"),
        "fr" => Ok("fre"),
        "es" => Ok("spa"),
        "it" => Ok("ita"),
        "ja" => Ok("jpn"),
        "ko" => Ok("kor"),
        _ => Err("invalid_discover_language"),
    }
}

fn search(q: String, sort: Option<&str>, page: u32) -> transport::Feed<'static> {
    let mut parameters = vec![
        ("q", q),
        ("fields", FIELDS.into()),
        ("limit", PAGE_SIZE.to_string()),
        ("page", page.to_string()),
    ];
    if let Some(sort) = sort {
        parameters.push(("sort", sort.into()));
    }
    transport::Feed {
        namespace: "books",
        origin: None,
        path: "/search.json",
        parameters,
        body: None,
    }
}

pub(super) fn lookup(
    input: &DiscoverQuery,
    category: BookCategory,
    today: NaiveDate,
) -> Result<transport::Feed<'static>, &'static str> {
    let page = input.page();
    let mut terms = Vec::new();
    match category {
        BookCategory::Children => terms.push("subject_key:juvenile_fiction".to_owned()),
        BookCategory::Comic => terms.push("subject_key:graphic_novels".to_owned()),
        _ => {}
    }
    if let Some(genre) = input.genre.as_deref() {
        if !SUBJECTS.iter().any(|(key, _)| *key == genre) {
            return Err("invalid_discover_genre");
        }
        terms.push(format!("subject_key:{genre}"));
    }
    if let Some(year) = input.year {
        terms.push(format!("first_publish_year:{year}"));
    }
    if let Some(language) = input.language()? {
        terms.push(format!("language:{}", marc_language(language)?));
    }
    let sort = input.sort()?;
    let search_text = input.search()?;
    let list = input.list()?;
    if search_text.is_none() && terms.is_empty() && sort.is_none() {
        let period = match list {
            List::Trending => Some("weekly"),
            List::Popular => Some("yearly"),
            _ => None,
        };
        if let Some(period) = period {
            return Ok(transport::Feed {
                namespace: "books",
                origin: None,
                path: if period == "weekly" {
                    "/trending/weekly.json"
                } else {
                    "/trending/yearly.json"
                },
                parameters: vec![("limit", PAGE_SIZE.to_string()), ("page", page.to_string())],
                body: None,
            });
        }
    }
    let year = today.year();
    let order = match (sort, search_text, list) {
        (Some(Sort::Popular), ..) => Some("readinglog"),
        (Some(Sort::Rating), ..) => Some("rating"),
        (Some(Sort::Newest), ..) => Some("new"),
        (None, Some(_), _) => None,
        (None, None, List::Trending) => Some("trending"),
        (None, None, List::Popular | List::New) => Some("readinglog"),
        (None, None, List::TopRated) => Some("rating"),
        (None, None, List::Upcoming) => return Err("invalid_discover_list"),
    };
    if search_text.is_none() && list == List::New && input.year.is_none() {
        terms.push(format!("first_publish_year:[{} TO {year}]", year - 1));
    }
    match order {
        Some("rating") => terms.push(RATED.into()),
        Some("new") if input.year.is_none() && list != List::New => {
            terms.push(format!("first_publish_year:[* TO {year}]"))
        }
        _ => {}
    }
    if let Some(query) = search_text {
        terms.insert(0, query.to_owned());
    }
    let q = if terms.is_empty() {
        "*:*".to_owned()
    } else {
        terms.join(" ")
    };
    Ok(search(q, order, page))
}

pub(super) fn decode(value: &Value, category: BookCategory, page: u32) -> (Vec<DiscoverItem>, u32) {
    let (works, more) = match value["works"].as_array() {
        Some(works) => (works.as_slice(), works.len() as u32 == PAGE_SIZE),
        None => (
            value["docs"]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_default(),
            u64::from(page * PAGE_SIZE) < value["numFound"].as_u64().unwrap_or(0),
        ),
    };
    let items = works
        .iter()
        .filter_map(|work| {
            let id = work["key"].as_str()?.strip_prefix("/works/")?.to_owned();
            Reference {
                entity: "work".into(),
                id: id.clone(),
                locale: "en".into(),
            }
            .validate("openlibrary")
            .ok()?;
            let votes = work["ratings_count"].as_u64().unwrap_or(0);
            Some(DiscoverItem {
                creators: work["author_name"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(text)
                    .take(3)
                    .collect(),
                year: work["first_publish_year"]
                    .as_u64()
                    .filter(|year| (1..=9999).contains(year))
                    .map(|year| year as u16),
                rating: work["ratings_average"]
                    .as_f64()
                    .filter(|rating| votes >= RATED_VOTES && (0.0..=5.0).contains(rating))
                    .map(|rating| (rating * 2.0) as f32),
                votes: u32::try_from(votes).unwrap_or(u32::MAX),
                poster: work["cover_i"]
                    .as_i64()
                    .filter(|cover| *cover > 0)
                    .map(|cover| format!("openlibrary-{cover}.jpg")),
                ..DiscoverItem::new(id, "work", category.value(), text(&work["title"])?)
            })
        })
        .collect();
    (items, total_pages(page, more))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn input(list: &str) -> DiscoverQuery {
        DiscoverQuery {
            kind: "books".into(),
            list: Some(list.into()),
            ..Default::default()
        }
    }

    fn resolve(input: &DiscoverQuery, category: BookCategory) -> transport::Feed<'static> {
        lookup(input, category, "2026-11-11".parse().unwrap()).unwrap()
    }

    fn parameter(feed: &transport::Feed, name: &str) -> Option<String> {
        feed.parameters
            .iter()
            .find(|(key, _)| *key == name)
            .map(|(_, value)| value.clone())
    }

    #[test]
    fn lists_map_to_trending_feeds_or_searches() {
        assert_eq!(
            resolve(&input("trending"), BookCategory::Book).path,
            "/trending/weekly.json"
        );
        assert_eq!(
            resolve(&input("popular"), BookCategory::Book).path,
            "/trending/yearly.json"
        );
        let popular = resolve(&input("popular"), BookCategory::Children);
        assert_eq!(popular.path, "/search.json");
        assert_eq!(
            parameter(&popular, "q").as_deref(),
            Some("subject_key:juvenile_fiction")
        );
        assert_eq!(parameter(&popular, "sort").as_deref(), Some("readinglog"));
        let new = resolve(&input("new"), BookCategory::Book);
        assert_eq!(
            parameter(&new, "q").as_deref(),
            Some("first_publish_year:[2025 TO 2026]")
        );
        let rated = resolve(&input("top_rated"), BookCategory::Comic);
        assert_eq!(
            parameter(&rated, "q").as_deref(),
            Some("subject_key:graphic_novels ratings_count:[25 TO *]")
        );
        assert_eq!(parameter(&rated, "sort").as_deref(), Some("rating"));
        assert!(
            lookup(
                &input("upcoming"),
                BookCategory::Book,
                "2026-11-11".parse().unwrap()
            )
            .is_err()
        );
    }

    #[test]
    fn filters_and_search_refine_the_query() {
        let mut filtered = input("trending");
        filtered.genre = Some("fantasy".into());
        filtered.year = Some(2020);
        filtered.language = Some("de".into());
        filtered.sort = Some("newest".into());
        let feed = resolve(&filtered, BookCategory::Children);
        assert_eq!(
            parameter(&feed, "q").as_deref(),
            Some(
                "subject_key:juvenile_fiction subject_key:fantasy first_publish_year:2020 language:ger"
            )
        );
        assert_eq!(parameter(&feed, "sort").as_deref(), Some("new"));
        let mut search = input("top_rated");
        search.query = Some("dune".into());
        let feed = resolve(&search, BookCategory::Book);
        assert_eq!(parameter(&feed, "q").as_deref(), Some("dune"));
        assert_eq!(parameter(&feed, "sort"), None);
        let mut sorted = input("trending");
        sorted.sort = Some("newest".into());
        assert_eq!(
            parameter(&resolve(&sorted, BookCategory::Book), "q").as_deref(),
            Some("first_publish_year:[* TO 2026]")
        );
        filtered.genre = Some("cooking-secrets".into());
        assert!(lookup(&filtered, BookCategory::Book, "2026-11-11".parse().unwrap()).is_err());
    }

    #[test]
    fn works_become_requestable_titles() {
        let (works, pages) = decode(
            &json!({"works":[{"key":"/works/OL17930368W","title":"Atomic Habits","author_name":["James Clear"],"cover_i":12539702,"first_publish_year":2016},{"key":"/books/OL1M","title":"Edition"}]}),
            BookCategory::Book,
            1,
        );
        assert_eq!(pages, 1);
        assert_eq!(works.len(), 1);
        assert_eq!(works[0].kind, "book");
        assert_eq!(works[0].poster.as_deref(), Some("openlibrary-12539702.jpg"));
        assert_eq!(works[0].creators, ["James Clear"]);
        let (rated, pages) = decode(
            &json!({"numFound":100,"docs":[{"key":"/works/OL1W","title":"Rated","ratings_average":4.5,"ratings_count":40},{"key":"/works/OL2W","title":"Rare","ratings_average":5.0,"ratings_count":1}]}),
            BookCategory::Comic,
            2,
        );
        assert_eq!(pages, 3);
        assert_eq!(rated[0].rating, Some(9.0));
        assert_eq!(rated[1].rating, None);
    }
}
