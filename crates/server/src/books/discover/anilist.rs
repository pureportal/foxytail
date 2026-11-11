use super::PAGE_SIZE;
use crate::metadata::{
    discover::{
        DiscoverItem, DiscoverQuery, List, Sort, images::valid_image_file, text, total_pages,
    },
    providers::{ANILIST_BANNERS, ANILIST_COVERS},
    transport,
};
use chrono::{Datelike, NaiveDate};
use serde_json::{Value, json};

const OVERVIEW_LIMIT: usize = 1200;
pub(super) const DOCUMENT: &str = "query ($page: Int, $perPage: Int, $sort: [MediaSort], $search: String, $country: CountryCode, $status: MediaStatus, $genre: String, $after: FuzzyDateInt, $before: FuzzyDateInt) { Page(page: $page, perPage: $perPage) { pageInfo { hasNextPage } media(type: MANGA, format_in: [MANGA, ONE_SHOT], isAdult: false, sort: $sort, search: $search, countryOfOrigin: $country, status: $status, genre: $genre, startDate_greater: $after, startDate_lesser: $before) { id type format isAdult title { english romaji native } startDate { year month day } description(asHtml: false) averageScore bannerImage coverImage { extraLarge } staff(perPage: 3) { edges { role node { name { full } } } } } } }";

pub(super) const GENRES: [&str; 17] = [
    "Action",
    "Adventure",
    "Comedy",
    "Drama",
    "Fantasy",
    "Horror",
    "Mahou Shoujo",
    "Mecha",
    "Music",
    "Mystery",
    "Psychological",
    "Romance",
    "Sci-Fi",
    "Slice of Life",
    "Sports",
    "Supernatural",
    "Thriller",
];

fn date(day: NaiveDate) -> u32 {
    day.year() as u32 * 10000 + day.month() * 100 + day.day()
}

pub(super) fn lookup(
    input: &DiscoverQuery,
    today: NaiveDate,
) -> Result<transport::Feed<'static>, &'static str> {
    if input.language.is_some() {
        return Err("invalid_discover_filter");
    }
    let mut variables = json!({"page": input.page(), "perPage": PAGE_SIZE});
    let list = input.list()?;
    let search = input.search()?;
    let default = match search {
        Some(query) => {
            variables["search"] = json!(query);
            "SEARCH_MATCH"
        }
        None => {
            variables["country"] = json!("JP");
            match list {
                List::Trending => "TRENDING_DESC",
                List::Popular => "POPULARITY_DESC",
                List::TopRated => "SCORE_DESC",
                List::New => {
                    variables["after"] = json!((today.year() as u32 - 1) * 10000);
                    variables["before"] = json!(date(today));
                    "POPULARITY_DESC"
                }
                List::Upcoming => {
                    variables["status"] = json!("NOT_YET_RELEASED");
                    "POPULARITY_DESC"
                }
            }
        }
    };
    let sort = match input.sort()? {
        Some(Sort::Popular) => "POPULARITY_DESC",
        Some(Sort::Rating) => "SCORE_DESC",
        Some(Sort::Newest) => "START_DATE_DESC",
        None => default,
    };
    variables["sort"] = json!([sort]);
    if let Some(genre) = input.genre.as_deref() {
        if !GENRES.contains(&genre) {
            return Err("invalid_discover_genre");
        }
        variables["genre"] = json!(genre);
    }
    if let Some(year) = input.year {
        variables["after"] = json!(u32::from(year) * 10000);
        variables["before"] = json!((u32::from(year) + 1) * 10000);
    }
    Ok(transport::Feed {
        namespace: "books",
        origin: None,
        path: "",
        parameters: Vec::new(),
        body: Some(json!({"query": DOCUMENT, "variables": variables})),
    })
}

fn overview(value: &Value) -> Option<String> {
    let description = value.as_str()?;
    let description = description
        .split_once("(Source")
        .map_or(description, |(summary, _)| summary);
    let clean = crate::books::inspect::clean(description);
    if clean.is_empty() {
        return None;
    }
    if clean.chars().count() <= OVERVIEW_LIMIT {
        return Some(clean);
    }
    let cut: String = clean.chars().take(OVERVIEW_LIMIT).collect();
    Some(format!(
        "{}…",
        cut.rsplit_once(' ').map_or(cut.as_str(), |(head, _)| head)
    ))
}

fn artwork(value: &Value, origin: &str, prefix: &str) -> Option<String> {
    value
        .as_str()
        .and_then(|url| url.strip_prefix(origin))
        .map(|name| format!("{prefix}{name}"))
        .filter(|file| valid_image_file(file))
}

pub(super) fn decode(value: &Value, page: u32) -> (Vec<DiscoverItem>, u32) {
    let items = value["data"]["Page"]["media"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|media| media["isAdult"] == false && media["type"] == "MANGA")
        .filter_map(|media| {
            let id = media["id"]
                .as_u64()
                .filter(|id| *id > 0 && *id <= i32::MAX as u64)?
                .to_string();
            let title = ["english", "romaji", "native"]
                .iter()
                .find_map(|key| text(&media["title"][*key]))?;
            let start = &media["startDate"];
            let year = start["year"]
                .as_u64()
                .filter(|year| (1..=9999).contains(year))
                .map(|year| year as u16);
            Some(DiscoverItem {
                original_title: text(&media["title"]["native"]).filter(|native| *native != title),
                creators: media["staff"]["edges"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter(|edge| {
                        edge["role"]
                            .as_str()
                            .is_some_and(|role| role.to_ascii_lowercase().starts_with("story"))
                    })
                    .filter_map(|edge| text(&edge["node"]["name"]["full"]))
                    .take(2)
                    .collect(),
                format: (media["format"] == "ONE_SHOT").then(|| "One shot".to_owned()),
                year,
                release_date: match (year, start["month"].as_u64(), start["day"].as_u64()) {
                    (Some(year), Some(month @ 1..=12), Some(day @ 1..=31)) => {
                        Some(format!("{year:04}-{month:02}-{day:02}"))
                    }
                    _ => None,
                },
                overview: overview(&media["description"]),
                rating: media["averageScore"]
                    .as_u64()
                    .filter(|score| (1..=100).contains(score))
                    .map(|score| score as f32 / 10.0),
                poster: artwork(
                    &media["coverImage"]["extraLarge"],
                    ANILIST_COVERS,
                    "anilist-",
                ),
                backdrop: artwork(&media["bannerImage"], ANILIST_BANNERS, "anilist-banner-"),
                ..DiscoverItem::new(id, "manga", "manga", title)
            })
        })
        .collect();
    (
        items,
        total_pages(
            page,
            value["data"]["Page"]["pageInfo"]["hasNextPage"] == true,
        ),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(list: &str) -> DiscoverQuery {
        DiscoverQuery {
            kind: "books".into(),
            list: Some(list.into()),
            ..Default::default()
        }
    }

    fn variables(input: &DiscoverQuery) -> serde_json::Map<String, Value> {
        let body = lookup(input, "2026-11-11".parse().unwrap())
            .unwrap()
            .body
            .unwrap();
        assert_eq!(body["query"], DOCUMENT);
        body["variables"].as_object().unwrap().clone()
    }

    #[test]
    fn document_declares_only_used_variables() {
        let declarations = DOCUMENT
            .strip_prefix("query (")
            .and_then(|rest| rest.split_once(')'))
            .unwrap()
            .0;
        for declaration in declarations.split(", ") {
            let name = declaration.split_once(':').unwrap().0;
            let usages = DOCUMENT
                .match_indices(name)
                .filter(|(index, _)| {
                    !DOCUMENT[index + name.len()..]
                        .starts_with(|next: char| next.is_ascii_alphanumeric())
                })
                .count();
            assert_eq!(usages, 2, "{name}");
        }
    }

    #[test]
    fn lists_and_filters_become_variables() {
        let trending = variables(&input("trending"));
        assert_eq!(trending["sort"], json!(["TRENDING_DESC"]));
        assert_eq!(trending["country"], "JP");
        let upcoming = variables(&input("upcoming"));
        assert_eq!(upcoming["status"], "NOT_YET_RELEASED");
        let new = variables(&input("new"));
        assert_eq!(new["after"], 20250000);
        assert_eq!(new["before"], 20261111);
        assert_eq!(
            variables(&input("top_rated"))["sort"],
            json!(["SCORE_DESC"])
        );
        let mut filtered = input("new");
        filtered.genre = Some("Horror".into());
        filtered.year = Some(2020);
        filtered.sort = Some("rating".into());
        let filtered = variables(&filtered);
        assert_eq!(filtered["genre"], "Horror");
        assert_eq!(filtered["after"], 20200000);
        assert_eq!(filtered["before"], 20210000);
        assert_eq!(filtered["sort"], json!(["SCORE_DESC"]));
        let mut search = input("trending");
        search.query = Some("akira".into());
        let search = variables(&search);
        assert_eq!(search["search"], "akira");
        assert_eq!(search["sort"], json!(["SEARCH_MATCH"]));
        assert!(!search.contains_key("country"));
        let mut invalid = input("trending");
        invalid.genre = Some("Hentai".into());
        assert!(lookup(&invalid, "2026-11-11".parse().unwrap()).is_err());
        invalid.genre = None;
        invalid.language = Some("ja".into());
        assert!(lookup(&invalid, "2026-11-11".parse().unwrap()).is_err());
    }

    #[test]
    fn media_become_manga_titles() {
        let (manga, pages) = decode(
            &json!({"data":{"Page":{"pageInfo":{"hasNextPage":true},"media":[
                {"id":30664,"type":"MANGA","format":"MANGA","isAdult":false,"title":{"english":"Akira","native":"アキラ"},"startDate":{"year":1982,"month":12,"day":20},"description":"Neo-Tokyo<br>2019. <i>Bold</i><br>(Source: Kodansha)","averageScore":85,"bannerImage":"https://s4.anilist.co/file/anilistcdn/media/manga/banner/30664-xyz.jpg","coverImage":{"extraLarge":"https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx30664-abc.jpg"},"staff":{"edges":[{"role":"Story & Art","node":{"name":{"full":"Katsuhiro Otomo"}}},{"role":"Assistant","node":{"name":{"full":"Satoshi Kon"}}}]}},
                {"id":2,"type":"MANGA","isAdult":true,"title":{"english":"Hidden"}}
            ]}}}),
            3,
        );
        assert_eq!(pages, 4);
        assert_eq!(manga.len(), 1);
        let akira = &manga[0];
        assert_eq!(akira.kind, "manga");
        assert_eq!(akira.original_title.as_deref(), Some("アキラ"));
        assert_eq!(akira.creators, ["Katsuhiro Otomo"]);
        assert_eq!(akira.release_date.as_deref(), Some("1982-12-20"));
        assert_eq!(akira.overview.as_deref(), Some("Neo-Tokyo 2019. Bold"));
        assert_eq!(akira.rating, Some(8.5));
        assert_eq!(akira.poster.as_deref(), Some("anilist-bx30664-abc.jpg"));
        assert_eq!(
            akira.backdrop.as_deref(),
            Some("anilist-banner-30664-xyz.jpg")
        );
    }
}
