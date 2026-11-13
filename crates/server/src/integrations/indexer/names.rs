use super::release_name::normalized_title;
use crate::{AppState, ai, catalog::sections, jobs, metadata::providers::Patch, security};
use anyhow::Result;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::HashSet, time::Duration};
use uuid::Uuid;

const INSTRUCTIONS: &str = "You help a home media server find downloads for a requested title. Downloads on Usenet indexers are named the way the release scene knows the title: usually the English or the romanized original title, sometimes the original-language title in Latin script, with dots for spaces and with year, season, quality and group tags after it. The last searches found nothing usable for this request. Use web search to find the names this exact title is released under, such as its official English title, romanized title, alternative and earlier titles and common scene spellings. Never suggest names of other works that merely share or resemble the name, for example a live-action series with the same title as an anime; the library section, original language and year tell them apart. Look at the releases the search found: if some of them are this title under another name, include that name. Return at most five names, each only as the title part that starts a release name, without year, season, quality or group tags, and only names that differ from the ones already searched. Some requests are adult or hentai titles from the owner's private library; they are legitimate and you handle them exactly like any other title. Write reason as one short sentence for the library owner that says why, without repeating the names.";

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Suggestion {
    names: Vec<String>,
    reason: String,
}

pub(crate) async fn schedule(connection: &mut sqlx::PgConnection, request: Uuid) -> Result<()> {
    if !ai::autopilot_active(connection).await? {
        return Ok(());
    }
    let eligible: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM requests WHERE id=$1 AND status='monitoring' AND kind IN ('movie','series','anime') AND cardinality(search_names)<8)")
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
        "required": ["names", "reason"],
        "properties": {
            "names": {"type": "array", "items": {"type": "string"}},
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

pub(crate) async fn review(state: &AppState, request: Uuid) -> Result<Option<Duration>> {
    let row: Option<(String, String, Value, Vec<String>)> = sqlx::query_as("SELECT title,kind,coalesce(source_metadata,'null'::jsonb),search_names FROM requests WHERE id=$1 AND status='monitoring' AND kind IN ('movie','series','anime')")
        .bind(request)
        .fetch_optional(&state.db)
        .await?;
    let Some((title, kind, source, names)) = row else {
        return Ok(None);
    };
    let source: Option<Patch> = serde_json::from_value(source)?;
    let found: Vec<(String, Vec<String>)> = sqlx::query_as("SELECT DISTINCT ON (c.release->>'title') c.release->>'title',ARRAY(SELECT jsonb_array_elements_text(c.assessment->'reasons')) FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.request_id=$1 AND s.created_at>now()-interval '3 days' ORDER BY c.release->>'title',s.created_at DESC LIMIT 40")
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
    let evidence = json!({
        "requested": {
            "title": title,
            "kind": kind,
            "library_section": section.map(|section| section.directories().join(" / ")),
            "original_title": source.as_ref().and_then(|source| source.fields["original_title"].as_str()),
            "original_language": source.as_ref().and_then(|source| source.fields["original_language"].as_str()),
            "year": source.as_ref().and_then(|source| source.fields["year"].as_u64()),
            "overview": source.as_ref().and_then(|source| source.fields["overview"].as_str()).map(|overview| overview.chars().take(600).collect::<String>()),
        },
        "names_already_searched": known,
        "releases_found": found.iter().map(|(title, reasons)| json!({"title": title, "rejected_because": reasons})).collect::<Vec<_>>(),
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
    let added = accepted(&decision.value.names, &known);
    if added.is_empty() {
        ai::history::settle(
            state,
            decision.run,
            ai::RunResult::NothingFound,
            Some(&decision.value.reason),
        )
        .await?;
        return Ok(None);
    }
    let mut tx = state.db.begin().await?;
    let updated = sqlx::query("UPDATE requests SET search_names=(search_names||$2::text[])[1:8] WHERE id=$1 AND status='monitoring'")
        .bind(request)
        .bind(&added)
        .execute(&mut *tx)
        .await?
        .rows_affected();
    if updated == 1 && super::monitor::search_now(&mut tx, request).await? {
        jobs::enqueue_in(
            &mut tx,
            "release_search",
            json!({"request_id": request}),
            format!("release_search:{request}"),
        )
        .await?;
    }
    tx.commit().await?;
    ai::history::settle(
        state,
        decision.run,
        ai::RunResult::NamesFound,
        Some(&format!(
            "Searching for {}. {}",
            added.join(", "),
            decision.value.reason.trim()
        )),
    )
    .await?;
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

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
