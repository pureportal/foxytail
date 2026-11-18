use super::models::{RecommendationKind, RecommendedKind};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashSet;
use uuid::Uuid;

pub(super) const PICK_LIMIT: usize = 25;
const KINDS: [(RecommendedKind, &str); 4] = [
    (RecommendedKind::Movie, "movie"),
    (RecommendedKind::Series, "series"),
    (RecommendedKind::Book, "book"),
    (RecommendedKind::Song, "song"),
];

#[derive(Clone, Copy)]
pub(super) struct Viewer {
    pub profile: Uuid,
    pub age_limit: Option<i32>,
}

#[derive(Debug, Deserialize, PartialEq)]
pub(super) struct Pick {
    pub title: String,
    pub year: Option<i32>,
    pub kind: RecommendedKind,
    pub creator: Option<String>,
    pub reason: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(super) enum Source {
    Library,
    Outside,
    Any,
}

impl Source {
    pub(super) fn admits(self, owned: bool) -> bool {
        match self {
            Self::Library => owned,
            Self::Outside => !owned,
            Self::Any => true,
        }
    }
}

#[derive(Debug, Deserialize, PartialEq)]
pub(super) struct Picks {
    #[serde(default)]
    pub understood: Option<String>,
    pub intro: String,
    pub source: Source,
    pub picks: Vec<Pick>,
}

fn clean(text: &str, limit: usize) -> String {
    text.trim()
        .chars()
        .filter(|character| !character.is_control())
        .take(limit)
        .collect()
}

fn range(kind: RecommendationKind) -> (usize, usize) {
    match kind {
        RecommendationKind::Playlist => (12, PICK_LIMIT),
        _ => (10, 14),
    }
}

pub(super) fn shown(kind: RecommendationKind) -> usize {
    match kind {
        RecommendationKind::Playlist => PICK_LIMIT,
        _ => 10,
    }
}

impl Picks {
    pub(super) fn normalized(self, kind: RecommendationKind) -> Option<Self> {
        let mut seen = HashSet::new();
        let picks: Vec<Pick> = self
            .picks
            .into_iter()
            .filter(|pick| kind.allows(pick.kind))
            .map(|pick| Pick {
                title: clean(&pick.title, 200),
                year: pick.year.filter(|year| (1000..=2100).contains(year)),
                kind: pick.kind,
                creator: pick
                    .creator
                    .map(|creator| clean(&creator, 200))
                    .filter(|creator| !creator.is_empty()),
                reason: clean(&pick.reason, 600),
            })
            .filter(|pick| {
                !pick.title.is_empty()
                    && seen.insert((
                        pick.title.to_lowercase(),
                        pick.kind,
                        pick.creator.as_deref().map(str::to_lowercase),
                    ))
            })
            .take(range(kind).1)
            .collect();
        (!picks.is_empty()).then(|| Self {
            understood: self
                .understood
                .map(|understood| clean(&understood, 500))
                .filter(|understood| !understood.is_empty()),
            intro: clean(&self.intro, 1000),
            source: if kind == RecommendationKind::Playlist {
                Source::Library
            } else {
                self.source
            },
            picks,
        })
    }
}

pub(super) fn schema(kind: RecommendationKind, spoken: bool) -> Value {
    let kinds: Vec<&str> = KINDS
        .iter()
        .filter(|(value, _)| kind.allows(*value))
        .map(|(_, name)| *name)
        .collect();
    let mut schema = json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["intro", "source", "picks"],
        "properties": {
            "intro": {"type": "string"},
            "source": {"type": "string", "enum": ["library", "outside", "any"]},
            "picks": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["title", "year", "kind", "creator", "reason"],
                    "properties": {
                        "title": {"type": "string"},
                        "year": {"type": ["integer", "null"]},
                        "kind": {"type": "string", "enum": kinds},
                        "creator": {"type": ["string", "null"]},
                        "reason": {"type": "string"},
                    },
                },
            },
        },
    });
    if spoken {
        schema["properties"]["understood"] = json!({"type": "string"});
        schema["required"] = json!(["understood", "intro", "source", "picks"]);
    }
    schema
}

pub(super) fn instructions(
    language: &str,
    kind: RecommendationKind,
    child: bool,
    spoken: bool,
) -> String {
    let scope = match kind {
        RecommendationKind::Any => {
            "movies, series, books or songs; recommend movies and series unless the request is about reading or music"
        }
        RecommendationKind::Movie => "movies only",
        RecommendationKind::AnimeMovie => "anime films only",
        RecommendationKind::Series => {
            "TV series only; do not suggest anime unless the request asks for it"
        }
        RecommendationKind::AnimeSeries => "anime series only",
        RecommendationKind::Book => "books only; comics and manga count as books",
        RecommendationKind::Song => "songs only",
        RecommendationKind::Playlist => {
            "songs only, forming one playlist in a listening order that flows well; use only songs from the library with the exact title and artist given there"
        }
    };
    let (fewest, most) = range(kind);
    let audience = if child {
        " The viewer is a child: recommend only titles suitable for children and use simple words."
    } else {
        ""
    };
    let speech = if spoken {
        " The new request was spoken and written down by speech recognition, so some words may be misheard. Treat it as the request the viewer most likely meant, using the library titles, the earlier turns and similar-sounding words to recover misheard titles, names and words. Put that request in understood as the viewer would have typed it: keep their language and every word that was heard correctly, and change only what was misheard."
    } else {
        ""
    };
    format!(
        "You recommend what to watch, read and listen to inside a home media app. Allowed picks: {scope}. The input lists the titles in the viewer's library, their recent history and their favorites. The library list is complete for the allowed kinds: a title that is not on it is not in the library. First decide source from the request and the earlier turns: library when the viewer wants titles they already have, outside when they want titles they do not have yet (for example \"not from my library\", \"something new\", \"what should I get\"), otherwise any. With library, pick only titles from the library list and use their exact library title. With outside, pick only titles that are not on the library list. With any, mix the best fits from the library and from outside. Suggest {fewest} to {most} picks that fit the request, best match first; the app shows the best ten that it can match, so give a few more than ten when you can. Give fewer only when the request is very narrow. Every pick must be exactly the allowed kind: for anime, only animated works, never a live-action film or series of the same name; give the year of the version you mean. Use the history and favorites to understand the viewer's taste and do not suggest titles they have already watched or read unless they ask for it. Earlier turns of the conversation are included; treat the new request as a refinement of them and do not repeat titles already suggested unless asked. For every pick give its original release year when you know it, creator (the main author of a book or the main artist of a song, otherwise null) and a reason: one or two short sentences about the work itself and why it fits this request. The app already shows whether a pick is in the library, so never mention in reasons or intro whether a title is or is not in the library, and never mention other picks. intro is one short sentence that sums up the selection. Write intro and reasons in the language with the BCP 47 tag {language}, as plain text without markdown. Search the web for recent or upcoming releases or when the request depends on current information.{audience}{speech}"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pick(title: &str, kind: RecommendedKind) -> Pick {
        Pick {
            title: title.into(),
            year: Some(1999),
            kind,
            creator: None,
            reason: " Because. ".into(),
        }
    }

    #[test]
    fn picks_are_trimmed_deduplicated_and_limited_to_the_requested_kind() {
        let picks = Picks {
            understood: Some("  A nice horror movie with some fun ".into()),
            intro: " Mind-bending picks ".into(),
            source: Source::Any,
            picks: vec![
                pick(" The Matrix ", RecommendedKind::Movie),
                pick("the matrix", RecommendedKind::Movie),
                pick("Dark", RecommendedKind::Series),
                Pick {
                    year: Some(12),
                    ..pick("Primer", RecommendedKind::Movie)
                },
                pick("Dune", RecommendedKind::Book),
                pick("  ", RecommendedKind::Movie),
            ],
        };
        let movies = picks.normalized(RecommendationKind::AnimeMovie).unwrap();
        assert_eq!(
            movies.understood.as_deref(),
            Some("A nice horror movie with some fun")
        );
        assert_eq!(movies.intro, "Mind-bending picks");
        assert_eq!(
            movies
                .picks
                .iter()
                .map(|pick| (pick.title.as_str(), pick.year))
                .collect::<Vec<_>>(),
            [("The Matrix", Some(1999)), ("Primer", None)]
        );
        assert_eq!(movies.picks[0].reason, "Because.");
        let empty = Picks {
            understood: None,
            intro: String::new(),
            source: Source::Any,
            picks: vec![pick("Dark", RecommendedKind::Series)],
        };
        assert!(empty.normalized(RecommendationKind::Movie).is_none());
    }

    #[test]
    fn songs_are_told_apart_by_artist() {
        let songs = Picks {
            understood: Some("   ".into()),
            intro: String::new(),
            source: Source::Outside,
            picks: vec![
                Pick {
                    creator: Some(" Johnny Cash ".into()),
                    ..pick("Hurt", RecommendedKind::Song)
                },
                Pick {
                    creator: Some("Nine Inch Nails".into()),
                    ..pick("Hurt", RecommendedKind::Song)
                },
                Pick {
                    creator: Some("johnny cash".into()),
                    ..pick("hurt", RecommendedKind::Song)
                },
                pick("Dune", RecommendedKind::Book),
            ],
        };
        let playlist = songs.normalized(RecommendationKind::Playlist).unwrap();
        assert_eq!(playlist.understood, None);
        assert_eq!(playlist.source, Source::Library);
        assert_eq!(
            playlist
                .picks
                .iter()
                .map(|pick| pick.creator.as_deref())
                .collect::<Vec<_>>(),
            [Some("Johnny Cash"), Some("Nine Inch Nails")]
        );
    }

    #[test]
    fn schema_offers_only_the_requested_kinds() {
        let kinds = |kind| {
            schema(kind, false)["properties"]["picks"]["items"]["properties"]["kind"]["enum"]
                .clone()
        };
        assert_eq!(kinds(RecommendationKind::AnimeSeries), json!(["series"]));
        assert_eq!(kinds(RecommendationKind::Playlist), json!(["song"]));
        assert_eq!(
            kinds(RecommendationKind::Any),
            json!(["movie", "series", "book", "song"])
        );
    }

    #[test]
    fn sources_admit_only_the_titles_the_viewer_asked_for() {
        assert!(Source::Library.admits(true) && !Source::Library.admits(false));
        assert!(Source::Outside.admits(false) && !Source::Outside.admits(true));
        assert!(Source::Any.admits(true) && Source::Any.admits(false));
        assert_eq!(
            schema(RecommendationKind::Movie, false)["properties"]["source"]["enum"],
            json!(["library", "outside", "any"])
        );
    }

    #[test]
    fn spoken_requests_ask_for_the_understood_request() {
        let typed = schema(RecommendationKind::Any, false);
        assert!(typed["properties"].get("understood").is_none());
        assert_eq!(typed["required"], json!(["intro", "source", "picks"]));
        let spoken = schema(RecommendationKind::Any, true);
        assert_eq!(
            spoken["properties"]["understood"],
            json!({"type": "string"})
        );
        assert_eq!(spoken["required"][0], "understood");
        assert!(!instructions("en", RecommendationKind::Any, false, false).contains("understood"));
        assert!(instructions("en", RecommendationKind::Any, false, true).contains("understood"));
    }
}
