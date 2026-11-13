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
    pub admin: bool,
}

#[derive(Debug, Deserialize, PartialEq)]
pub(super) struct Pick {
    pub title: String,
    pub year: Option<i32>,
    pub kind: RecommendedKind,
    pub creator: Option<String>,
    pub reason: String,
}

#[derive(Debug, Deserialize, PartialEq)]
pub(super) struct Picks {
    pub intro: String,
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
        _ => (6, 10),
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
            intro: clean(&self.intro, 1000),
            picks,
        })
    }
}

pub(super) fn schema(kind: RecommendationKind) -> Value {
    let kinds: Vec<&str> = KINDS
        .iter()
        .filter(|(value, _)| kind.allows(*value))
        .map(|(_, name)| *name)
        .collect();
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["intro", "picks"],
        "properties": {
            "intro": {"type": "string"},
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
    })
}

pub(super) fn instructions(language: &str, kind: RecommendationKind, child: bool) -> String {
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
    format!(
        "You recommend what to watch, read and listen to inside a home media app. Suggest {fewest} to {most} picks that fit the viewer's request, best match first; give fewer only when the request is very narrow. Allowed picks: {scope}. The input lists the viewer's library, their recent history and their favorites. Prefer titles from the library whenever they fit and use the exact library title for them; add titles outside the library when they fit better or the request asks for something new. Use the history and favorites to understand the viewer's taste and do not suggest titles they have already watched or read unless they ask for it. Earlier turns of the conversation are included; treat the new request as a refinement of them and do not repeat titles already suggested unless asked. For every pick give its original release year when you know it, creator (the main author of a book or the main artist of a song, otherwise null) and a reason: one or two short sentences that say specifically why it fits this request. intro is one short sentence that sums up the selection. Write intro and reasons in the language with the BCP 47 tag {language}, as plain text without markdown. Search the web for recent or upcoming releases or when the request depends on current information.{audience}"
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
            intro: " Mind-bending picks ".into(),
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
            intro: String::new(),
            picks: vec![pick("Dark", RecommendedKind::Series)],
        };
        assert!(empty.normalized(RecommendationKind::Movie).is_none());
    }

    #[test]
    fn songs_are_told_apart_by_artist() {
        let songs = Picks {
            intro: String::new(),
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
            schema(kind)["properties"]["picks"]["items"]["properties"]["kind"]["enum"].clone()
        };
        assert_eq!(kinds(RecommendationKind::AnimeSeries), json!(["series"]));
        assert_eq!(kinds(RecommendationKind::Playlist), json!(["song"]));
        assert_eq!(
            kinds(RecommendationKind::Any),
            json!(["movie", "series", "book", "song"])
        );
    }
}
