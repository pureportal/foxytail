use super::{Person, TitleDetails};
use crate::metadata::discover::images::valid_image_file;
use serde_json::Value;
use std::collections::HashSet;

const CAST_LIMIT: usize = 30;
const CREW_LIMIT: usize = 12;
const KEYWORD_LIMIT: usize = 40;
const NAME_LIMIT: usize = 20;
const MOVIE_CREW: [&str; 9] = [
    "Director",
    "Screenplay",
    "Writer",
    "Story",
    "Novel",
    "Characters",
    "Original Music Composer",
    "Director of Photography",
    "Editor",
];
const SERIES_CREW: [&str; 3] = [
    "Original Music Composer",
    "Director of Photography",
    "Casting",
];

fn text(value: &Value, limit: usize) -> Option<String> {
    let text = value.as_str()?.trim();
    (!text.is_empty()
        && text.len() <= limit
        && !text
            .chars()
            .any(|c| c.is_control() && c != '\n' && c != '\r' && c != '\t'))
    .then(|| text.to_owned())
}

fn names(values: &Value, field: &str, limit: usize) -> Vec<String> {
    let mut seen = HashSet::new();
    values
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|value| text(&value[field], 200))
        .filter(|name| seen.insert(name.to_lowercase()))
        .take(limit)
        .collect()
}

fn profile(value: &Value) -> Option<String> {
    value
        .as_str()?
        .strip_prefix('/')
        .filter(|file| valid_image_file(file))
        .map(str::to_owned)
}

fn count(value: &Value) -> Option<u32> {
    value
        .as_u64()
        .and_then(|value| u32::try_from(value).ok())
        .filter(|value| *value > 0)
}

fn release_date(value: &Value) -> Option<String> {
    let date = text(value, 10)?;
    chrono::NaiveDate::parse_from_str(&date, "%Y-%m-%d").ok()?;
    Some(date)
}

fn home_release_date(value: &Value) -> Option<String> {
    value["release_dates"]["results"]
        .as_array()?
        .iter()
        .filter_map(|region| region["release_dates"].as_array())
        .flatten()
        .filter(|date| matches!(date["type"].as_u64(), Some(4 | 5)))
        .filter_map(|date| date["release_date"].as_str()?.get(..10))
        .filter(|day| chrono::NaiveDate::parse_from_str(day, "%Y-%m-%d").is_ok())
        .min()
        .map(str::to_owned)
}

fn rating(value: &Value) -> (Option<f64>, Option<u32>) {
    let votes = count(&value["vote_count"]);
    let average = value["vote_average"]
        .as_f64()
        .filter(|average| votes.is_some() && (0.0..=10.0).contains(average) && *average > 0.0)
        .map(|average| (average * 10.0).round() / 10.0);
    (average, average.and(votes))
}

fn certification(value: &Value, movie: bool) -> Option<String> {
    let region = value[if movie {
        "release_dates"
    } else {
        "content_ratings"
    }]["results"]
        .as_array()?
        .iter()
        .find(|entry| entry["iso_3166_1"] == "US")?;
    if movie {
        let mut dates: Vec<&Value> = region["release_dates"].as_array()?.iter().collect();
        dates.sort_by_key(|date| date["type"].as_u64().unwrap_or(u64::MAX));
        dates
            .into_iter()
            .find_map(|date| text(&date["certification"], 16))
    } else {
        text(&region["rating"], 16)
    }
}

fn trailer(value: &Value) -> Option<String> {
    let videos = value["videos"]["results"].as_array()?;
    let candidates = videos.iter().filter(|video| {
        video["site"] == "YouTube"
            && video["type"] == "Trailer"
            && video["key"].as_str().is_some_and(|key| {
                (6..=20).contains(&key.len())
                    && key
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
            })
    });
    let (official, other): (Vec<&Value>, Vec<&Value>) =
        candidates.partition(|video| video["official"] == true);
    official
        .into_iter()
        .chain(other)
        .next()
        .and_then(|video| video["key"].as_str())
        .map(str::to_owned)
}

fn person(value: &Value, role: Option<String>) -> Option<Person> {
    Some(Person {
        name: text(&value["name"], 200)?,
        role,
        profile: profile(&value["profile_path"]),
    })
}

fn movie_cast(value: &Value) -> Vec<Person> {
    let mut cast: Vec<&Value> = value["credits"]["cast"]
        .as_array()
        .into_iter()
        .flatten()
        .collect();
    cast.sort_by_key(|entry| entry["order"].as_u64().unwrap_or(u64::MAX));
    cast.into_iter()
        .filter_map(|entry| person(entry, text(&entry["character"], 200)))
        .take(CAST_LIMIT)
        .collect()
}

fn series_cast(value: &Value) -> Vec<Person> {
    let mut cast: Vec<&Value> = value["aggregate_credits"]["cast"]
        .as_array()
        .into_iter()
        .flatten()
        .collect();
    cast.sort_by_key(|entry| entry["order"].as_u64().unwrap_or(u64::MAX));
    cast.into_iter()
        .filter_map(|entry| {
            let role = entry["roles"]
                .as_array()
                .into_iter()
                .flatten()
                .max_by_key(|role| role["episode_count"].as_u64().unwrap_or(0))
                .and_then(|role| text(&role["character"], 200));
            person(entry, role)
        })
        .take(CAST_LIMIT)
        .collect()
}

fn crew(entries: &[(&Value, String)], jobs: &[&str]) -> Vec<Person> {
    let mut seen = HashSet::new();
    let mut crew: Vec<(usize, Person)> = entries
        .iter()
        .filter_map(|(entry, job)| {
            let rank = jobs.iter().position(|candidate| candidate == job)?;
            let person = person(entry, Some(job.clone()))?;
            seen.insert((person.name.clone(), job.clone()))
                .then_some((rank, person))
        })
        .collect();
    crew.sort_by_key(|(rank, _)| *rank);
    crew.into_iter()
        .map(|(_, person)| person)
        .take(CREW_LIMIT)
        .collect()
}

fn movie_crew(value: &Value) -> Vec<Person> {
    let entries: Vec<(&Value, String)> = value["credits"]["crew"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| Some((entry, text(&entry["job"], 100)?)))
        .collect();
    crew(&entries, &MOVIE_CREW)
}

fn series_crew(value: &Value) -> Vec<Person> {
    let creators = value["created_by"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| person(entry, Some("Creator".into())));
    let entries: Vec<(&Value, String)> = value["aggregate_credits"]["crew"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|entry| {
            entry["jobs"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(move |job| Some((entry, text(&job["job"], 100)?)))
        })
        .collect();
    creators
        .chain(crew(&entries, &SERIES_CREW))
        .take(CREW_LIMIT)
        .collect()
}

pub(super) fn decode(entity: &str, id: &str, value: &Value) -> Option<TitleDetails> {
    let movie = entity == "movie";
    if value["id"]
        .as_u64()
        .map(|found| found.to_string())
        .as_deref()
        != Some(id)
        || value["adult"] == true
    {
        return None;
    }
    let (rating, votes) = rating(value);
    Some(TitleDetails {
        overview: text(&value["overview"], 16000),
        tagline: text(&value["tagline"], 500),
        genres: names(&value["genres"], "name", NAME_LIMIT),
        keywords: names(
            &value["keywords"][if movie { "keywords" } else { "results" }],
            "name",
            KEYWORD_LIMIT,
        ),
        release_date: release_date(
            &value[if movie {
                "release_date"
            } else {
                "first_air_date"
            }],
        ),
        home_release_date: movie.then(|| home_release_date(value)).flatten(),
        runtime: if movie {
            count(&value["runtime"])
        } else {
            count(&value["episode_run_time"][0])
                .or_else(|| count(&value["last_episode_to_air"]["runtime"]))
        }
        .filter(|minutes| *minutes <= 1000),
        certification: certification(value, movie),
        minimum_age: super::age::minimum_age(value, movie),
        rating,
        ratings: Vec::new(),
        votes,
        status: text(&value["status"], 50),
        original_title: text(
            &value[if movie {
                "original_title"
            } else {
                "original_name"
            }],
            300,
        )
        .filter(|original| {
            Some(original.as_str()) != value[if movie { "title" } else { "name" }].as_str()
        }),
        original_language: text(&value["original_language"], 16),
        studios: names(&value["production_companies"], "name", NAME_LIMIT),
        networks: names(&value["networks"], "name", NAME_LIMIT),
        countries: names(&value["production_countries"], "name", NAME_LIMIT),
        collection: text(&value["belongs_to_collection"]["name"], 300),
        seasons: count(&value["number_of_seasons"]),
        episodes: count(&value["number_of_episodes"]),
        trailer: trailer(value),
        cast: if movie {
            movie_cast(value)
        } else {
            series_cast(value)
        },
        crew: if movie {
            movie_crew(value)
        } else {
            series_crew(value)
        },
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn movie_details_keep_credits_tags_ratings_and_trailer() {
        let details = decode(
            "movie",
            "42",
            &json!({
                "id": 42,
                "adult": false,
                "title": "Ten Dance",
                "original_title": "10DANCE",
                "tagline": "  Two dancers.  ",
                "overview": "A story.",
                "release_date": "2025-12-18",
                "runtime": 128,
                "vote_average": 7.66,
                "vote_count": 210,
                "status": "Released",
                "original_language": "ja",
                "genres": [{"name": "Drama"}, {"name": "Romance"}, {"name": "drama"}],
                "keywords": {"keywords": [{"name": "dance"}, {"name": "rivalry"}]},
                "production_companies": [{"name": "Netflix"}],
                "production_countries": [{"name": "Japan"}],
                "belongs_to_collection": null,
                "release_dates": {"results": [
                    {"iso_3166_1": "DE", "release_dates": [{"certification": "12", "type": 3, "release_date": "2025-12-18T00:00:00.000Z"}, {"certification": "", "type": 5, "release_date": "2026-03-02T00:00:00.000Z"}]},
                    {"iso_3166_1": "US", "release_dates": [{"certification": "", "type": 4, "release_date": "2026-02-10T00:00:00.000Z"}, {"certification": "TV-MA", "type": 6}]}
                ]},
                "videos": {"results": [
                    {"site": "YouTube", "type": "Teaser", "key": "teaser00001", "official": true},
                    {"site": "YouTube", "type": "Trailer", "key": "fan00000001", "official": false},
                    {"site": "YouTube", "type": "Trailer", "key": "official001", "official": true},
                    {"site": "Vimeo", "type": "Trailer", "key": "vimeo000001", "official": true}
                ]},
                "credits": {
                    "cast": [
                        {"name": "Second", "character": "Rival", "profile_path": "/second.jpg", "order": 1},
                        {"name": "First", "character": "Lead", "profile_path": "/../bad.jpg", "order": 0}
                    ],
                    "crew": [
                        {"name": "Composer", "job": "Original Music Composer"},
                        {"name": "Grip", "job": "Key Grip"},
                        {"name": "Maker", "job": "Director", "profile_path": "/maker.png"},
                        {"name": "Maker", "job": "Director"}
                    ]
                }
            }),
        )
        .unwrap();
        assert_eq!(details.tagline.as_deref(), Some("Two dancers."));
        assert_eq!(details.genres, ["Drama", "Romance"]);
        assert_eq!(details.keywords, ["dance", "rivalry"]);
        assert_eq!(details.release_date.as_deref(), Some("2025-12-18"));
        assert_eq!(details.home_release_date.as_deref(), Some("2026-02-10"));
        assert_eq!((details.rating, details.votes), (Some(7.7), Some(210)));
        assert_eq!(details.certification.as_deref(), Some("TV-MA"));
        assert_eq!(details.original_title.as_deref(), Some("10DANCE"));
        assert_eq!(details.trailer.as_deref(), Some("official001"));
        assert_eq!(details.cast[0].name, "First");
        assert_eq!(details.cast[0].profile, None);
        assert_eq!(details.cast[1].profile.as_deref(), Some("second.jpg"));
        assert_eq!(
            details
                .crew
                .iter()
                .map(|person| (person.name.as_str(), person.role.as_deref()))
                .collect::<Vec<_>>(),
            [
                ("Maker", Some("Director")),
                ("Composer", Some("Original Music Composer"))
            ]
        );
    }

    #[test]
    fn series_details_use_aggregate_credits_and_creators() {
        let details = decode(
            "tv",
            "7",
            &json!({
                "id": 7,
                "name": "Show",
                "original_name": "Show",
                "first_air_date": "2022-09-21",
                "episode_run_time": [],
                "last_episode_to_air": {"runtime": 44},
                "number_of_seasons": 2,
                "number_of_episodes": 24,
                "networks": [{"name": "Disney+"}],
                "keywords": {"results": [{"name": "space"}]},
                "content_ratings": {"results": [{"iso_3166_1": "US", "rating": "TV-14"}]},
                "created_by": [{"name": "Creator", "profile_path": "/creator.jpg"}],
                "aggregate_credits": {
                    "cast": [{"name": "Lead", "order": 0, "profile_path": "/lead.jpg", "roles": [
                        {"character": "Cameo", "episode_count": 1},
                        {"character": "Hero", "episode_count": 24}
                    ]}],
                    "crew": [{"name": "Composer", "jobs": [{"job": "Original Music Composer"}]}]
                }
            }),
        )
        .unwrap();
        assert_eq!(details.runtime, Some(44));
        assert_eq!(details.original_title, None);
        assert_eq!((details.seasons, details.episodes), (Some(2), Some(24)));
        assert_eq!(details.networks, ["Disney+"]);
        assert_eq!(details.keywords, ["space"]);
        assert_eq!(details.certification.as_deref(), Some("TV-14"));
        assert_eq!(details.cast[0].role.as_deref(), Some("Hero"));
        assert_eq!(details.crew[0].role.as_deref(), Some("Creator"));
        assert_eq!(details.crew[1].name, "Composer");
    }

    #[test]
    fn mismatched_or_adult_results_are_rejected() {
        assert!(decode("movie", "42", &json!({"id": 43})).is_none());
        assert!(decode("movie", "42", &json!({"id": 42, "adult": true})).is_none());
    }
}
