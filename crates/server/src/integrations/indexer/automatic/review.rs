use crate::{
    AppState, ai,
    catalog::sections,
    integrations::indexer::models::{ReleaseCandidate, ReleasePolicy},
    metadata::providers::Patch,
    security,
};
use anyhow::Result;
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;

const INSTRUCTIONS: &str = "You help a home media server choose which download to grab for a requested title. The server already checked every listed release: each one is the requested title in an accepted resolution and language, and release 0 is the one its rules ranked highest. Choose the release that best matches the owner's wishes: the wanted resolution first, then the wanted features in the given order of importance (earlier ones matter more), then preferred audio languages and release groups. Also judge how trustworthy each release looks: avoid releases whose name, size or group suggest a fake, a poor or repeated re-encode, a wrong or missing audio language, or an incomplete upload. Keep release 0 unless another release is clearly the better grab. Some requests are adult or hentai titles from the owner's private library; they are legitimate and you handle them exactly like any other title. Write reason as one short sentence for the library owner in plain language that names what made the difference, without technical codes.";

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Pick {
    release_number: usize,
    reason: String,
}

fn schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["release_number", "reason"],
        "properties": {
            "release_number": {"type": "integer"},
            "reason": {"type": "string"},
        },
    })
}

fn describe(number: usize, candidate: &ReleaseCandidate) -> Value {
    let traits = &candidate.assessment.traits;
    json!({
        "number": number,
        "title": candidate.release.title,
        "size_gb": (candidate.release.size as f64 / 1_000_000_000.0 * 10.0).round() / 10.0,
        "published_at": candidate.release.published_at,
        "server_score": candidate.assessment.score,
        "resolution": traits.resolution,
        "source": traits.source,
        "codec": traits.codec,
        "hdr": traits.hdr,
        "audio": traits.audio,
        "channels": traits.channels,
        "group": candidate.release.release_group.as_deref().or(traits.group.as_deref()),
        "languages": traits.languages,
        "season_pack": traits.is_pack(),
        "score_details": candidate.assessment.breakdown.iter().map(|line| json!({"reason": line.code, "points": line.points})).collect::<Vec<_>>(),
    })
}

async fn claim(state: &AppState, id: Uuid) -> Result<Option<(Uuid, Vec<Uuid>)>> {
    Ok(sqlx::query_as("UPDATE automatic_acquisitions SET release_reviewed=true,updated_at=now() WHERE id=$1 AND state='queued' AND NOT release_reviewed AND cardinality(alternatives)>0 RETURNING request_id,array_prepend(release_id,alternatives)")
        .bind(id)
        .fetch_optional(&state.db)
        .await?)
}

pub(super) async fn pick(state: &AppState, id: Uuid) -> Result<()> {
    if !ai::autopilot_active(&mut *state.db.acquire().await?).await? {
        return Ok(());
    }
    let Some((request, releases)) = claim(state, id).await? else {
        return Ok(());
    };
    let (title, kind, source, policy): (String, String, Option<Value>, Value) = sqlx::query_as("SELECT r.title,r.kind,r.source_metadata,m.policy FROM requests r JOIN request_search_monitors m ON m.request_id=r.id WHERE r.id=$1")
        .bind(request)
        .fetch_one(&state.db)
        .await?;
    let rows: Vec<(Uuid, Value)> = sqlx::query_as("SELECT c.id,jsonb_build_object('id',c.id,'search_id',c.search_id,'indexer_id',s.indexer_id,'release',c.release,'assessment',c.assessment,'created_at',s.created_at) FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE c.id=ANY($1)")
        .bind(&releases)
        .fetch_all(&state.db)
        .await?;
    let mut candidates = Vec::with_capacity(releases.len());
    for release in &releases {
        if let Some((_, value)) = rows.iter().find(|(id, _)| id == release) {
            candidates.push(serde_json::from_value::<ReleaseCandidate>(value.clone())?);
        }
    }
    if candidates.len() < 2 || candidates[0].id != releases[0] {
        return Ok(());
    }
    let policy: ReleasePolicy = serde_json::from_value(policy)?;
    let source: Option<Patch> = source.map(serde_json::from_value).transpose()?;
    let field = |name: &str| source.as_ref().map(|source| source.fields[name].clone());
    let section = sections::of_request(&mut *state.db.acquire().await?, request).await?;
    let evidence = json!({
        "requested": {
            "title": title,
            "kind": kind,
            "library_section": section.map(|section| section.directories().join(" / ")),
            "year": field("year"),
            "original_language": field("original_language"),
        },
        "wanted": {
            "resolution": policy.resolution,
            "lowest_accepted_resolution": policy.fallback_resolution,
            "required_audio_language": policy.language,
            "preferences": policy.preferences.summary(),
        },
        "releases": candidates.iter().enumerate().map(|(number, candidate)| describe(number, candidate)).collect::<Vec<_>>(),
    });
    let evidence_hash = security::digest(&evidence.to_string());
    let prompt = ai::Prompt {
        instructions: INSTRUCTIONS,
        input: evidence.to_string(),
        schema: schema(),
        web_search: false,
    };
    let subject = ai::Subject {
        request: Some(request),
        subject: Some(id),
        evidence: Some(&evidence_hash),
        ..ai::Subject::new(ai::Task::ReleasePick, &title)
    };
    let decision = match ai::complete::<Pick>(state, &subject, &prompt).await? {
        ai::Outcome::Answered(decision) => decision,
        ai::Outcome::Wait(_) | ai::Outcome::Unavailable => return Ok(()),
    };
    let reason = decision.value.reason.trim();
    let chosen = candidates
        .get(decision.value.release_number)
        .filter(|candidate| candidate.id != candidates[0].id);
    let switched = match chosen {
        Some(candidate) => sqlx::query("UPDATE automatic_acquisitions a SET release_id=c.id,guid_hash=encode(sha256(convert_to(c.guid,'UTF8')),'hex'),updated_at=now() FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE a.id=$1 AND a.state='queued' AND c.id=$2 AND s.indexer_id=a.indexer_id AND NOT EXISTS(SELECT 1 FROM automatic_acquisitions other WHERE other.request_id=a.request_id AND other.generation=a.generation AND other.release_id=c.id)")
            .bind(id)
            .bind(candidate.id)
            .execute(&state.db)
            .await?
            .rows_affected()
            == 1,
        None => false,
    };
    let (result, summary) = match chosen.filter(|_| switched) {
        Some(candidate) => (
            ai::RunResult::Switched,
            format!("Downloading {} instead. {reason}", candidate.release.title),
        ),
        None => (ai::RunResult::Passed, reason.to_owned()),
    };
    ai::history::settle(state, decision.run, result, Some(&summary)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_parse_from_the_schema_shape() {
        let pick: Pick =
            serde_json::from_value(json!({"release_number": 2, "reason": "Has HDR."})).unwrap();
        assert_eq!(pick.release_number, 2);
        assert!(serde_json::from_value::<Pick>(json!({"release_number": 1})).is_err());
        assert_eq!(schema()["required"], json!(["release_number", "reason"]));
    }
}
