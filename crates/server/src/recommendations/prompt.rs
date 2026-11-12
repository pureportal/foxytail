use super::models::{RecommendationKind, RecommendedKind};
use crate::{AppState, catalog, movies, television};
use anyhow::Result;
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashSet;
use uuid::Uuid;

pub(super) const PICK_LIMIT: usize = 10;
const LIBRARY_LIMIT: i64 = 500;
const HISTORY_LIMIT: i64 = 40;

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

impl Picks {
    pub(super) fn normalized(self, kind: RecommendationKind) -> Option<Self> {
        let mut seen = HashSet::new();
        let picks: Vec<Pick> = self
            .picks
            .into_iter()
            .filter(|pick| match kind {
                RecommendationKind::Any => true,
                RecommendationKind::Movie => pick.kind == RecommendedKind::Movie,
                RecommendationKind::Series => pick.kind == RecommendedKind::Series,
            })
            .map(|pick| Pick {
                title: clean(&pick.title, 200),
                year: pick.year.filter(|year| (1870..=2100).contains(year)),
                kind: pick.kind,
                reason: clean(&pick.reason, 600),
            })
            .filter(|pick| {
                !pick.title.is_empty() && seen.insert((pick.title.to_lowercase(), pick.kind))
            })
            .take(PICK_LIMIT)
            .collect();
        (!picks.is_empty()).then(|| Self {
            intro: clean(&self.intro, 1000),
            picks,
        })
    }
}

pub(super) fn schema() -> Value {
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
                    "required": ["title", "year", "kind", "reason"],
                    "properties": {
                        "title": {"type": "string"},
                        "year": {"type": ["integer", "null"]},
                        "kind": {"type": "string", "enum": ["movie", "series"]},
                        "reason": {"type": "string"},
                    },
                },
            },
        },
    })
}

pub(super) fn instructions(language: &str, kind: RecommendationKind, child: bool) -> String {
    let scope = match kind {
        RecommendationKind::Any => "movies or series",
        RecommendationKind::Movie => "movies only",
        RecommendationKind::Series => "series only",
    };
    let audience = if child {
        " The viewer is a child: recommend only titles suitable for children and use simple words."
    } else {
        ""
    };
    format!(
        "You recommend what to watch inside a home media app. Suggest 6 to {PICK_LIMIT} {scope} that fit the viewer's request, best match first; give fewer only when the request is very narrow. The input lists the viewer's library, what they watched recently and their favorites. Prefer titles from the library whenever they fit and use the exact library title for them; add titles outside the library when they fit better or the request asks for something new. Use the history and favorites to understand the viewer's taste and do not suggest titles they have already watched unless they ask for it. Earlier turns of the conversation are included; treat the new request as a refinement and do not repeat titles already suggested unless asked. For every pick give its original release year when you know it and a reason: one or two short sentences that say specifically why it fits this request. intro is one short sentence that sums up the selection. Write intro and reasons in the language with the BCP 47 tag {language}, as plain text without markdown. Search the web for recent or upcoming releases or when the request depends on current information.{audience}"
    )
}

async fn library(state: &AppState, viewer: Viewer) -> Result<Vec<String>> {
    let sql = format!(
        "SELECT title,year,kind FROM (
            SELECT w.title,w.year,'movie' AS kind,(SELECT max(i.created_at) FROM movie_items m JOIN items i ON i.id=m.item_id WHERE m.movie_id=w.id) AS added FROM movie_works w JOIN libraries l ON l.id=w.library_id WHERE {access} AND NOT l.protected AND {present}
            UNION ALL
            SELECT s.title,NULL::int,CASE WHEN s.kind='anime' THEN 'anime series' ELSE 'series' END,(SELECT max(i.created_at) FROM tv_episodes e JOIN tv_episode_items m ON m.episode_id=e.id JOIN items i ON i.id=m.item_id WHERE e.series_id=s.id) FROM tv_series s JOIN libraries l ON l.id=s.library_id WHERE {series} AND NOT l.protected
        ) t ORDER BY added DESC NULLS LAST,title LIMIT $4",
        access = catalog::ACCESS,
        present = movies::catalog::PRESENT,
        series = television::catalog::series_filter(),
    );
    let rows: Vec<(String, Option<i32>, String)> = sqlx::query_as(sqlx::AssertSqlSafe(sql))
        .bind(viewer.admin)
        .bind(viewer.profile)
        .bind(false)
        .bind(LIBRARY_LIMIT)
        .fetch_all(&state.db)
        .await?;
    Ok(rows
        .into_iter()
        .map(|(title, year, kind)| match year {
            Some(year) => format!("{title} ({year}, {kind})"),
            None => format!("{title} ({kind})"),
        })
        .collect())
}

async fn personal(state: &AppState, viewer: Viewer, source: &str) -> Result<Vec<String>> {
    let sql = format!(
        "SELECT title FROM (
            SELECT coalesce(w.title,s.title) AS title,max(x.at) AS at FROM {source} x JOIN items i ON i.id=x.item_id JOIN libraries l ON l.id=i.library_id
            LEFT JOIN movie_items m ON m.item_id=i.id LEFT JOIN movie_works w ON w.id=m.movie_id
            LEFT JOIN tv_episode_items te ON te.item_id=i.id LEFT JOIN tv_episodes e ON e.id=te.episode_id LEFT JOIN tv_series s ON s.id=e.series_id
            WHERE x.profile_id=$1 AND NOT l.protected AND (w.id IS NOT NULL OR s.id IS NOT NULL)
            GROUP BY 1
        ) t ORDER BY at DESC LIMIT $2"
    );
    Ok(sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
        .bind(viewer.profile)
        .bind(HISTORY_LIMIT)
        .fetch_all(&state.db)
        .await?)
}

pub(super) async fn context(state: &AppState, viewer: Viewer) -> Result<Value> {
    Ok(json!({
        "library": library(state, viewer).await?,
        "recently_watched": personal(state, viewer, "(SELECT profile_id,item_id,updated_at AS at FROM progress WHERE watched OR position>0)").await?,
        "favorites": personal(state, viewer, "(SELECT profile_id,item_id,now() AS at FROM favorites)").await?,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pick(title: &str, kind: RecommendedKind) -> Pick {
        Pick {
            title: title.into(),
            year: Some(1999),
            kind,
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
                pick("  ", RecommendedKind::Movie),
            ],
        };
        let movies = picks.normalized(RecommendationKind::Movie).unwrap();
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
}
