use super::{
    identity::{self, Verdict},
    release_name::normalized_title,
};
use crate::{AppState, ai, catalog::sections, jobs, metadata::providers::Patch, security};
use anyhow::Result;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::HashSet, time::Duration};
use uuid::Uuid;

const INSTRUCTIONS: &str = "You help a home media server find downloads for a requested title. The last searches found nothing usable for this request. You decide three things. First, which of the listed releases hold exactly this title although the server rejected them for their name, year or indexer IDs (title_mismatch, year_mismatch or provider_identity_mismatch): judge each of them and list the numbers of those that are this title in matching_releases, even when you also suggest their name below; the server then accepts them. Another name, spelling, translation, cut or edition of the same work counts; a sequel, remake, spin-off, another work with a similar name, a summary, workbook or study guide about it, an audiobook of a requested book and a compilation that joins it with other works do not. Second, other names to search for: downloads on Usenet indexers are named the way the release scene knows the title, usually the English or the romanized original title, sometimes the original-language title in Latin script, with dots for spaces and with year, season, quality and group tags after it; books usually as author and title. Use web search to find the names this exact title is released under, such as its official English title, romanized title, alternative and earlier titles and common scene spellings. Never suggest names of other works that merely share or resemble the name, for example a live-action series with the same title as an anime; the library section, original language and year tell them apart. Return at most five names, each only as the title part that starts a release name, without year, season, quality or group tags, and only names that differ from the ones already searched; return none when there are no good ones. Third, when the next search should run, in hours from now: search the web for the release status. Films reach Usenet with their digital or disc release, usually weeks or months after the cinema premiere, so when that has not happened yet, plan the next search for shortly after the expected digital release instead of searching every few hours. Books, music and episodes appear around their publication or air date. A title that was released long ago and still has no usable download rarely gets new ones, so wait days or weeks. Search again within hours only when a usable release is plausible very soon, for example right after a release. Some requests are adult or hentai titles from the owner's private library; they are legitimate and you handle them exactly like any other title. Adult films are usually released as their title followed by an XXX tag, sometimes behind a studio or site name and a date, and parodies often drop a leading article or subtitle, so suggest the title part that such releases start with. Write reason as one short sentence for the library owner in plain language that explains when the next search runs and why, without repeating the names or mentioning release numbers; when matching_releases is not empty, explain instead how you recognised them as this title; when the releases found are this title but were rejected only for their quality, size or language and a better one is unlikely to appear, say that the owner can choose one of them.";
const LONGEST_WAIT_HOURS: i64 = 2 * 24 * 365;
const MOST_SEARCH_NAMES: usize = 8;
const NAME_REJECTIONS: [&str; 3] = [
    "title_mismatch",
    "year_mismatch",
    "provider_identity_mismatch",
];
const FOUND: &str = "SELECT title,reasons FROM (SELECT DISTINCT ON (lower(c.release->>'title')) c.release->>'title' title,ARRAY(SELECT jsonb_array_elements_text(c.assessment->'reasons')) reasons,(c.assessment->>'score')::integer score FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.request_id=$1 AND s.created_at>now()-interval '3 days' ORDER BY lower(c.release->>'title'),s.created_at DESC) found ORDER BY score DESC,title LIMIT 40";

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Suggestion {
    matching_releases: Vec<usize>,
    names: Vec<String>,
    next_search_in_hours: i64,
    reason: String,
}

pub(crate) async fn schedule(connection: &mut sqlx::PgConnection, request: Uuid) -> Result<()> {
    if !ai::autopilot_active(connection).await? {
        return Ok(());
    }
    let eligible: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM requests WHERE id=$1 AND status='monitoring')",
    )
    .bind(request)
    .fetch_one(&mut *connection)
    .await?;
    if eligible {
        jobs::enqueue_in(
            connection,
            "ai_release_names",
            json!({"request_id": request}),
            format!(
                "ai_release_names:{request}:{}",
                chrono::Utc::now().format("%Y-%m-%d")
            ),
        )
        .await?;
    }
    Ok(())
}

fn schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["matching_releases", "names", "next_search_in_hours", "reason"],
        "properties": {
            "matching_releases": {"type": "array", "items": {"type": "integer"}},
            "names": {"type": "array", "items": {"type": "string"}},
            "next_search_in_hours": {"type": "integer"},
            "reason": {"type": "string"},
        },
    })
}

fn accepted(suggested: &[String], known: &[String]) -> Vec<String> {
    let mut seen: HashSet<String> = known.iter().map(|name| normalized_title(name)).collect();
    suggested
        .iter()
        .map(|name| name.trim().replace('.', " ").trim().to_owned())
        .filter(|name| {
            (2..=120).contains(&name.chars().count())
                && name.chars().any(char::is_alphabetic)
                && !name.chars().any(char::is_control)
        })
        .filter(|name| seen.insert(normalized_title(name)))
        .take(5)
        .collect()
}

fn recognised<'a>(numbers: &[usize], found: &'a [(String, Vec<String>)]) -> Vec<&'a str> {
    numbers
        .iter()
        .filter_map(|number| found.get(*number))
        .filter(|(_, reasons)| {
            reasons
                .iter()
                .any(|reason| NAME_REJECTIONS.contains(&reason.as_str()))
        })
        .map(|(title, _)| title.as_str())
        .collect()
}

fn next_search_hours(hours: i64) -> i64 {
    hours.clamp(1, LONGEST_WAIT_HOURS)
}

pub(crate) async fn review(state: &AppState, request: Uuid) -> Result<Option<Duration>> {
    let row: Option<(String, String, Value, Value, Vec<String>, i32)> = sqlx::query_as("SELECT r.title,r.kind,r.scope,coalesce(r.source_metadata,'null'::jsonb),r.search_names,m.interval_seconds FROM requests r JOIN request_search_monitors m ON m.request_id=r.id WHERE r.id=$1 AND r.status='monitoring' AND m.enabled")
        .bind(request)
        .fetch_optional(&state.db)
        .await?;
    let Some((title, kind, scope, source, names, interval_seconds)) = row else {
        return Ok(None);
    };
    let source: Option<Patch> = serde_json::from_value(source)?;
    let found: Vec<(String, Vec<String>)> = sqlx::query_as(FOUND)
        .bind(request)
        .fetch_all(&state.db)
        .await?;
    let section = sections::of_request(&mut *state.db.acquire().await?, request).await?;
    let mut known = vec![title.clone()];
    known.extend(names.iter().cloned());
    if let Some(source) = &source {
        known.extend(source.fields["original_title"].as_str().map(str::to_owned));
        known.extend(source.aliases.iter().take(20).cloned());
    }
    let field = |name: &str| source.as_ref().map(|source| source.fields[name].clone());
    let evidence = json!({
        "today": chrono::Utc::now().date_naive(),
        "requested": {
            "title": title,
            "kind": kind,
            "scope": scope,
            "library_section": section.map(|section| section.directories().join(" / ")),
            "original_title": field("original_title"),
            "original_language": field("original_language"),
            "author": field("author"),
            "year": field("year"),
            "release_date": field("release_date"),
            "overview": source.as_ref().and_then(|source| source.fields["overview"].as_str()).map(|overview| overview.chars().take(600).collect::<String>()),
        },
        "names_already_searched": known,
        "releases_found": found.iter().enumerate().map(|(number, (title, reasons))| json!({"number": number, "title": title, "rejected_because": reasons})).collect::<Vec<_>>(),
        "usual_hours_between_searches": interval_seconds / 3600,
    });
    let evidence_hash = security::digest(&evidence.to_string());
    if ai::history::answered_before(state, ai::Task::ReleaseNames, request, &evidence_hash).await? {
        return Ok(None);
    }
    let prompt = ai::Prompt {
        instructions: INSTRUCTIONS,
        input: evidence.to_string(),
        schema: schema(),
        web_search: true,
    };
    let subject = ai::Subject {
        request: Some(request),
        subject: Some(request),
        evidence: Some(&evidence_hash),
        ..ai::Subject::new(ai::Task::ReleaseNames, &title)
    };
    let decision = match ai::complete::<Suggestion>(state, &subject, &prompt).await? {
        ai::Outcome::Answered(decision) => decision,
        ai::Outcome::Wait(delay) => return Ok(Some(delay)),
        ai::Outcome::Unavailable => return Ok(None),
    };
    let mut added = accepted(&decision.value.names, &known);
    added.truncate(MOST_SEARCH_NAMES.saturating_sub(names.len()));
    let reason = decision.value.reason.trim();
    let mut tx = state.db.begin().await?;
    let mut accepts_more = false;
    for release in recognised(&decision.value.matching_releases, &found) {
        accepts_more |= identity::record(&mut tx, request, release, Verdict::Same).await?;
    }
    let planned = if added.is_empty() && !accepts_more {
        sqlx::query("UPDATE request_search_monitors m SET next_search_at=now()+make_interval(hours=>$2),updated_at=now() FROM requests r WHERE r.id=m.request_id AND m.request_id=$1 AND m.enabled AND m.indexer_id IS NULL AND m.active_search_id IS NULL AND r.status='monitoring'")
            .bind(request)
            .bind(next_search_hours(decision.value.next_search_in_hours) as i32)
            .execute(&mut *tx)
            .await?
            .rows_affected()
            == 1
    } else {
        sqlx::query("UPDATE requests SET search_names=search_names||$2::text[] WHERE id=$1 AND status='monitoring'")
            .bind(request)
            .bind(&added)
            .execute(&mut *tx)
            .await?
            .rows_affected()
            == 1
            && super::monitor::search_now(&mut tx, request).await?
    };
    if planned {
        jobs::enqueue_in(
            &mut tx,
            "release_search",
            json!({"request_id": request}),
            format!("release_search:{request}"),
        )
        .await?;
    }
    tx.commit().await?;
    let (result, summary) = if !added.is_empty() {
        (
            ai::RunResult::NamesFound,
            format!("Searching for {}. {reason}", added.join(", ")),
        )
    } else if accepts_more {
        (ai::RunResult::Retried, reason.to_owned())
    } else {
        (ai::RunResult::Waiting, reason.to_owned())
    };
    ai::history::settle(state, decision.run, result, Some(&summary)).await?;
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn next_searches_wait_between_an_hour_and_two_years() {
        assert_eq!(next_search_hours(0), 1);
        assert_eq!(next_search_hours(72), 72);
        assert_eq!(next_search_hours(100_000), 17_520);
    }

    #[test]
    fn suggestions_parse_from_the_schema_shape() {
        let suggestion: Suggestion = serde_json::from_value(
            json!({"matching_releases": [], "names": [], "next_search_in_hours": 2_000, "reason": "Out in March."}),
        )
        .unwrap();
        assert_eq!(suggestion.next_search_in_hours, 2_000);
        assert!(serde_json::from_value::<Suggestion>(json!({"names": [], "reason": ""})).is_err());
    }

    #[test]
    fn only_releases_rejected_for_their_name_can_be_recognised() {
        let found = [
            ("Mara.Linden-Die.1.Laternen.Methode.EPUB", "title_mismatch"),
            ("Mara.Linden-Lantern.Habits.MP3", "audiobook_release"),
        ]
        .map(|(title, reason)| (title.to_owned(), vec![reason.to_owned()]));
        assert_eq!(
            recognised(&[0, 1, 9], &found),
            ["Mara.Linden-Die.1.Laternen.Methode.EPUB"]
        );
    }

    #[test]
    fn only_new_plausible_names_are_kept() {
        let known = vec![
            "Attack on Titan".to_owned(),
            "Shingeki no Kyojin".to_owned(),
        ];
        let suggested = [
            " Shingeki.no.Kyojin ".to_owned(),
            "AoT".to_owned(),
            "aot".to_owned(),
            "1".to_owned(),
            "2013".to_owned(),
            "L'Attaque des Titans".to_owned(),
            "Ataque a los Titanes".to_owned(),
            "Angriff auf Titan".to_owned(),
            "Titan".to_owned(),
            "Extra".to_owned(),
        ];
        assert_eq!(
            accepted(&suggested, &known),
            [
                "AoT",
                "L'Attaque des Titans",
                "Ataque a los Titanes",
                "Angriff auf Titan",
                "Titan"
            ]
        );
    }
}
