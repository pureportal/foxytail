use super::metadata;
use anyhow::Result;
use serde_json::{Value, json};
use sqlx::{Postgres, Transaction};
use std::path::Path;
use uuid::Uuid;

#[derive(sqlx::FromRow)]
struct Source {
    library_id: Uuid,
    title: String,
    metadata: Value,
    external_ids: Value,
    metadata_provenance: Value,
    path: Option<String>,
}

pub async fn sync(tx: &mut Transaction<'_, Postgres>, item: Uuid) -> Result<()> {
    let source: Option<Source>=sqlx::query_as("SELECT i.library_id,i.title,i.metadata,i.external_ids,i.metadata_provenance,(SELECT path FROM media_files WHERE item_id=i.id ORDER BY available DESC,size DESC,id LIMIT 1) AS path FROM items i JOIN libraries l ON l.id=i.library_id WHERE i.id=$1 AND i.kind='music' AND NOT l.protected FOR UPDATE OF i")
        .bind(item).fetch_optional(&mut **tx).await?;
    let Some(mut source) = source else {
        sqlx::query("DELETE FROM music_tracks WHERE item_id=$1")
            .bind(item)
            .execute(&mut **tx)
            .await?;
        return Ok(());
    };
    let Some(path) = source.path.as_deref() else {
        return Ok(());
    };
    for (field, provenance) in source.metadata_provenance.as_object().into_iter().flatten() {
        if provenance["source"] == "user" && source.metadata.get(field).is_none() {
            source.metadata[field] = if field.ends_with("_credits") {
                json!([])
            } else {
                Value::Null
            };
        }
    }
    metadata::validate(&source.metadata)?;
    let credits = metadata::credits(&source.metadata)?;
    sqlx::query(
        "SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':music:' || $1,0))",
    )
    .bind(source.library_id.to_string())
    .execute(&mut **tx)
    .await?;
    let (recording_id, identity_review) = metadata::reference(
        &source.metadata,
        &source.external_ids,
        "musicbrainz_recordingid",
        "recording",
    );
    let key = recording_id
        .map(|id| format!("musicbrainz:{id}"))
        .unwrap_or_else(|| format!("item:{item}"));
    let recording_title = metadata::text(&source.metadata, "recording_title", 300)?
        .unwrap_or_else(|| source.title.clone());
    let recording_override = source.metadata.get("recording_title").is_some();
    let recording:Uuid=sqlx::query_scalar("INSERT INTO music_recordings(id,library_id,identity_key,title,external_id,identity_review) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(library_id,identity_key) DO UPDATE SET title=CASE WHEN $7 OR music_recordings.external_id IS NULL THEN $4 ELSE music_recordings.title END,identity_review=$6 RETURNING id")
        .bind(Uuid::new_v4()).bind(source.library_id).bind(key).bind(recording_title).bind(recording_id).bind(identity_review).bind(recording_override).fetch_one(&mut **tx).await?;
    let (release, disc, release_fields) = if let Some(album) =
        metadata::text(&source.metadata, "album", 300)?
    {
        let (release_external, _) = metadata::reference(
            &source.metadata,
            &source.external_ids,
            "musicbrainz_releaseid",
            "release",
        );
        let (group_external, _) = metadata::reference(
            &source.metadata,
            &source.external_ids,
            "musicbrainz_releasegroupid",
            "release-group",
        );
        let group_key = group_external
            .map(|id| format!("musicbrainz:{id}"))
            .or_else(|| release_external.map(|id| format!("release:{id}")))
            .unwrap_or_else(|| {
                format!(
                    "local:{}",
                    crate::security::digest(&metadata::group_key(
                        &source.metadata,
                        &album,
                        &credits
                    ))
                )
            });
        let group:Uuid=sqlx::query_scalar("INSERT INTO music_release_groups(id,library_id,identity_key,title,external_id) VALUES($1,$2,$3,$4,$5) ON CONFLICT(library_id,identity_key) DO UPDATE SET title=$4 RETURNING id")
            .bind(Uuid::new_v4()).bind(source.library_id).bind(&group_key).bind(&album).bind(group_external).fetch_one(&mut **tx).await?;
        let edition = metadata::text(&source.metadata, "edition", 300)?;
        let catalog = metadata::text(&source.metadata, "catalog_number", 300)?;
        let label = metadata::text(&source.metadata, "label", 300)?;
        let year = metadata::year(&source.metadata)?;
        let release_key = release_external
            .map(|id| format!("musicbrainz:{id}"))
            .unwrap_or_else(|| {
                format!(
                    "local:{}",
                    crate::security::digest(
                        &json!([
                            metadata::normalized(&album),
                            Path::new(path).parent(),
                            edition,
                            catalog,
                        ])
                        .to_string()
                    )
                )
            });
        let fields = json!({"title":album,"edition":edition,"catalog_number":catalog,"label":label,"year":year,"genres":metadata::genres(&source.metadata)});
        let release:Uuid=sqlx::query_scalar("INSERT INTO music_releases(id,library_id,group_id,identity_key,source_fields,external_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(library_id,identity_key) DO UPDATE SET group_id=$3 RETURNING id")
            .bind(Uuid::new_v4()).bind(source.library_id).bind(group).bind(release_key).bind(&fields).bind(release_external).fetch_one(&mut **tx).await?;
        let disc_number = metadata::position(&source.metadata, "disc")?.0;
        let disc:Uuid=sqlx::query_scalar("INSERT INTO music_discs(id,library_id,release_id,number) VALUES($1,$2,$3,$4) ON CONFLICT(release_id,number) DO UPDATE SET number=EXCLUDED.number RETURNING id")
            .bind(Uuid::new_v4()).bind(source.library_id).bind(release).bind(disc_number).fetch_one(&mut **tx).await?;
        (Some(release), Some(disc), Some(fields))
    } else {
        (None, None, None)
    };
    let (number, position_label) = metadata::position(&source.metadata, "track")?;
    let sort_position = metadata::sort_position(position_label.as_deref().unwrap_or(""));
    sqlx::query("INSERT INTO music_tracks(item_id,library_id,recording_id,release_id,disc_id,number,position_label,sort_position) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(item_id) DO UPDATE SET recording_id=$3,release_id=$4,disc_id=$5,number=$6,position_label=$7,sort_position=$8")
        .bind(item).bind(source.library_id).bind(recording).bind(release).bind(disc).bind(number).bind(position_label).bind(sort_position).execute(&mut **tx).await?;
    sqlx::query("DELETE FROM music_credits WHERE item_id=$1")
        .bind(item)
        .execute(&mut **tx)
        .await?;
    let mut artist_sources =
        std::collections::BTreeMap::<Uuid, super::sources::ArtistSource>::new();
    for credit in credits {
        let key = credit
            .external_id
            .map(|id| format!("musicbrainz:{id}"))
            .unwrap_or_else(|| format!("name:{}", metadata::normalized(&credit.name)));
        let fields = json!({"name":credit.canonical_name.as_deref().unwrap_or(&credit.name)});
        let artist:Uuid=sqlx::query_scalar("INSERT INTO music_artists(id,library_id,identity_key,source_fields,external_id,identity_review) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(library_id,identity_key) DO UPDATE SET identity_review=$6 RETURNING id")
            .bind(Uuid::new_v4()).bind(source.library_id).bind(key).bind(&fields).bind(credit.external_id).bind(credit.identity_review).fetch_one(&mut **tx).await?;
        let candidate = super::sources::ArtistSource {
            artist_id: artist,
            fields,
            explicit_name: credit.canonical_name.is_some(),
        };
        if artist_sources.get(&artist).is_none_or(|previous| {
            candidate.explicit_name && !previous.explicit_name
                || candidate.explicit_name == previous.explicit_name
                    && candidate.fields["name"].as_str() < previous.fields["name"].as_str()
        }) {
            artist_sources.insert(artist, candidate);
        }
        sqlx::query("INSERT INTO music_credits(item_id,library_id,artist_id,role,position,credited_name,joinphrase) VALUES($1,$2,$3,$4,$5,$6,$7)")
            .bind(item).bind(source.library_id).bind(artist).bind(credit.role).bind(credit.position).bind(credit.name).bind(credit.joinphrase).execute(&mut **tx).await?;
    }
    super::sources::sync(
        tx,
        source.library_id,
        item,
        release.zip(release_fields),
        artist_sources.into_values().collect(),
    )
    .await?;
    Ok(())
}

pub async fn rebuild(state: &crate::AppState, library: Uuid) -> Result<()> {
    let mut cursor = Uuid::nil();
    loop {
        let items:Vec<(Uuid,Value)>=sqlx::query_as("SELECT i.id,f.probe FROM items i JOIN libraries l ON l.id=i.library_id JOIN LATERAL(SELECT probe FROM media_files WHERE item_id=i.id ORDER BY available DESC,size DESC,id LIMIT 1) f ON true WHERE i.library_id=$1 AND i.id>$2 AND i.kind='music' AND NOT l.protected ORDER BY i.id LIMIT 100")
            .bind(library).bind(cursor).fetch_all(&state.db).await?;
        if items.is_empty() {
            return Ok(());
        }
        for (id, probe) in items {
            let mut tx = state.db.begin().await?;
            let fields =
                super::tags::fields(&probe["format"]["tags"], &probe["format"]["duration"]);
            crate::metadata::apply_sources(
                &mut tx,
                id,
                vec![("tags", Some(json!({"fields":fields})))],
            )
            .await?;
            sync(&mut tx, id).await?;
            tx.commit().await?;
            cursor = id;
        }
    }
}
