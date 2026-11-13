use super::{Acquisition, naming::clean};
use crate::{AppState, imports, jobs, metadata::providers::Patch, requests};
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};
use uuid::Uuid;

fn collect(source: &Path) -> Result<Vec<PathBuf>> {
    let mut paths = Vec::new();
    for (index, entry) in walkdir::WalkDir::new(source)
        .follow_links(false)
        .into_iter()
        .enumerate()
    {
        ensure!(index < 10000, "Download file limit exceeded");
        let entry = entry?;
        ensure!(
            !entry.file_type().is_symlink(),
            "Download links are forbidden"
        );
        let hidden = entry
            .file_name()
            .to_str()
            .is_none_or(|name| name.starts_with('.'));
        if entry.file_type().is_file() && !hidden && crate::books::format(entry.path()).is_some() {
            ensure!(paths.len() < 2000, "Too many book files");
            paths.push(entry.into_path());
        }
    }
    ensure!(!paths.is_empty(), "Download has no books");
    paths.sort();
    Ok(paths)
}

fn extension(path: &Path) -> String {
    match crate::books::format(path) {
        Some("fbz") => "fb2.zip".into(),
        _ => path
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or("book")
            .to_ascii_lowercase(),
    }
}

pub(crate) fn plan(
    kind: &str,
    fields: Option<&Value>,
    title: &str,
    language: Option<&str>,
    files: &[PathBuf],
) -> (PathBuf, Vec<String>) {
    let title = clean(
        fields
            .and_then(|fields| fields["title"].as_str())
            .unwrap_or(title),
    );
    let title = if title.is_empty() {
        "Untitled".to_owned()
    } else {
        title
    };
    let author = fields
        .and_then(|fields| fields["author"].as_str())
        .map(clean)
        .filter(|author| !author.is_empty());
    let year = fields.and_then(|fields| fields["year"].as_u64());
    let comics = matches!(kind, "comic" | "manga");
    let directory = if comics {
        PathBuf::from(&title)
    } else {
        let folder = match year {
            Some(year) => format!("{title} ({year})"),
            None => title.clone(),
        };
        match &author {
            Some(author) => PathBuf::from(author).join(folder),
            None => PathBuf::from(folder),
        }
    };
    let mut formats: HashMap<String, usize> = HashMap::new();
    for file in files {
        *formats.entry(extension(file)).or_default() += 1;
    }
    let tag = language
        .map(|language| format!(" [{language}]"))
        .unwrap_or_default();
    let names = files
        .iter()
        .map(|file| {
            let format = extension(file);
            if !comics && formats[&format] == 1 {
                format!("{title}{tag}.{format}")
            } else {
                let stem = file
                    .file_name()
                    .and_then(|name| name.to_str())
                    .map(|name| name.strip_suffix(&format!(".{format}")).unwrap_or(name))
                    .map(clean)
                    .filter(|stem| !stem.is_empty())
                    .unwrap_or_else(|| title.clone());
                format!("{stem}{tag}.{format}")
            }
        })
        .collect();
    (directory, names)
}

async fn download_language(
    state: &AppState,
    acquisition: Uuid,
    request: Uuid,
) -> Result<Option<String>> {
    let (wanted, found): (Vec<String>, Option<Value>) = sqlx::query_as("SELECT r.languages,c.assessment->'traits'->'languages' FROM requests r JOIN acquisitions a ON a.request_id=r.id LEFT JOIN release_candidates c ON c.id=a.release_id WHERE a.id=$1 AND r.id=$2")
        .bind(acquisition)
        .bind(request)
        .fetch_one(&state.db)
        .await?;
    let found: Vec<String> = found
        .map(serde_json::from_value)
        .transpose()?
        .unwrap_or_default();
    Ok(found
        .into_iter()
        .find(|language| wanted.contains(language))
        .or_else(|| (wanted.len() == 1).then(|| wanted[0].clone())))
}

pub(super) async fn import(
    state: &AppState,
    id: Uuid,
    acquisition: &Acquisition,
    source: &Path,
    source_root: &Path,
    root: &Path,
    inspect_only: bool,
) -> Result<()> {
    let directory = source.to_owned();
    let files = tokio::task::spawn_blocking(move || collect(&directory)).await??;
    let mut manifest = Vec::with_capacity(files.len());
    for file in &files {
        let file = jobs::safe_path(source_root, file).await?;
        manifest.push(json!({
            "path": file.strip_prefix(source_root)?.to_str().ok_or_else(|| anyhow::anyhow!("Unsupported book filename"))?,
            "fingerprint": jobs::fingerprint(&file).await?,
            "size": tokio::fs::metadata(&file).await?.len(),
        }));
    }
    let (title, metadata): (String, Value) = sqlx::query_as(
        "SELECT title,coalesce(source_metadata,'null'::jsonb) FROM requests WHERE id=$1",
    )
    .bind(acquisition.request_id)
    .fetch_one(&state.db)
    .await?;
    let source_metadata: Option<Patch> = serde_json::from_value(metadata)?;
    let language = download_language(state, id, acquisition.request_id).await?;
    let (relative, names) = plan(
        &acquisition.kind,
        source_metadata.as_ref().map(|source| &source.fields),
        &title,
        language.as_deref(),
        &files,
    );
    let target = root.join(&relative);
    let mut tx = state.db.begin().await?;
    let status: String = sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
        .bind(acquisition.request_id)
        .fetch_one(&mut *tx)
        .await?;
    if !matches!(
        status.as_str(),
        "validating" | "importing" | "needs_attention"
    ) {
        return Ok(());
    }
    let mut details: Value =
        sqlx::query_scalar("SELECT details FROM acquisitions WHERE id=$1 FOR UPDATE")
            .bind(id)
            .fetch_one(&mut *tx)
            .await?;
    if let Some(previous) = details.get("import_manifest") {
        ensure!(
            previous == &json!(manifest),
            "Download changed after inspection"
        );
    }
    details["import_manifest"] = json!(manifest);
    if inspect_only {
        details
            .as_object_mut()
            .unwrap()
            .remove("import_reinspection");
        sqlx::query("UPDATE acquisitions SET status='needs_attention',details=$2 WHERE id=$1")
            .bind(id)
            .bind(details)
            .execute(&mut *tx)
            .await?;
        requests::record_change(
            &mut tx,
            acquisition.request_id,
            "needs_attention",
            Some("import_identity_review"),
        )
        .await?;
        tx.commit().await?;
        return Ok(());
    }
    sqlx::query("UPDATE acquisitions SET status='importing',details=$2 WHERE id=$1")
        .bind(id)
        .bind(details)
        .execute(&mut *tx)
        .await?;
    requests::record_change(
        &mut tx,
        acquisition.request_id,
        "importing",
        Some("import_started"),
    )
    .await?;
    tx.commit().await?;
    imports::prepare_parent(root, &target).await?;
    let mut destinations = Vec::with_capacity(files.len());
    for ((file, name), entry) in files.iter().zip(&names).zip(&manifest) {
        let destination = target.join(name);
        let journal: Uuid = sqlx::query_scalar("INSERT INTO import_journal(id,acquisition_id,library_id,source,destination,state,fingerprint) VALUES($1,$2,$3,$4,$5,'approved',$6) ON CONFLICT(acquisition_id,source) WHERE acquisition_id IS NOT NULL DO UPDATE SET updated_at=now() RETURNING id")
            .bind(Uuid::new_v4())
            .bind(id)
            .bind(acquisition.library_id)
            .bind(file.to_str().ok_or_else(|| anyhow::anyhow!("Unsupported book filename"))?)
            .bind(destination.to_str().ok_or_else(|| anyhow::anyhow!("Unsupported destination name"))?)
            .bind(entry["fingerprint"].as_str())
            .fetch_one(&state.db)
            .await?;
        imports::copy_file(state, journal).await?;
        destinations.push(destination.to_string_lossy().into_owned());
    }
    imports::publish_library(state, acquisition.library_id).await?;
    let mut tx = state.db.begin().await?;
    let status: String = sqlx::query_scalar("SELECT status FROM requests WHERE id=$1 FOR UPDATE")
        .bind(acquisition.request_id)
        .fetch_one(&mut *tx)
        .await?;
    ensure!(status == "importing", "Request import state changed");
    let items: Vec<Uuid> = sqlx::query_scalar("SELECT DISTINCT f.item_id FROM import_journal j JOIN media_files f ON f.path=j.destination AND f.available AND f.fingerprint=j.fingerprint JOIN items i ON i.id=f.item_id WHERE j.acquisition_id=$1 AND j.state='published' AND i.library_id=$2 AND j.destination=ANY($3)")
        .bind(id)
        .bind(acquisition.library_id)
        .bind(&destinations)
        .fetch_all(&mut *tx)
        .await?;
    ensure!(!items.is_empty(), "Imported books unavailable");
    let published: i64 = sqlx::query_scalar("SELECT count(*) FROM import_journal WHERE acquisition_id=$1 AND state='published' AND destination=ANY($2)")
        .bind(id)
        .bind(&destinations)
        .fetch_one(&mut *tx)
        .await?;
    ensure!(
        published == destinations.len() as i64,
        "Import manifest incomplete"
    );
    for item in &items {
        sqlx::query(
            "INSERT INTO request_items(request_id,item_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        )
        .bind(acquisition.request_id)
        .bind(item)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query("UPDATE acquisitions SET status='imported' WHERE id=$1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    let missing = requests::coverage::missing_languages(&mut tx, acquisition.request_id)
        .await
        .map_err(|error| anyhow::anyhow!(error.1))?;
    if missing.is_empty() {
        requests::record_change(
            &mut tx,
            acquisition.request_id,
            "available",
            Some("import_completed"),
        )
        .await?;
    } else {
        requests::record_change(
            &mut tx,
            acquisition.request_id,
            "monitoring",
            Some("languages_pending"),
        )
        .await?;
        if crate::integrations::indexer::monitor::search_now(&mut tx, acquisition.request_id)
            .await?
        {
            jobs::enqueue_in(
                &mut tx,
                "release_search",
                json!({"request_id": acquisition.request_id}),
                format!("release_search:{}", acquisition.request_id),
            )
            .await?;
        }
    }
    tx.commit().await?;
    if super::selected_release(state, id)
        .await?
        .is_some_and(|release| release.verified)
    {
        super::remove_source(id, source_root).await;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(fields: Value) -> Patch {
        serde_json::from_value(json!({
            "provider":"openlibrary",
            "reference":{"entity":"work","id":"OL893415W","locale":"en"},
            "fields":fields,
            "external_ids":{},
            "aliases":[],
            "fetched_at":"2026-01-01T00:00:00Z",
            "attribution":"Open Library"
        }))
        .unwrap()
    }

    #[test]
    fn books_are_filed_by_author_and_title_and_comics_by_series() {
        let dune =
            source(json!({"title":"Dune: Deluxe Edition","author":"Frank Herbert","year":1965}));
        let (directory, names) = plan(
            "book",
            Some(&dune.fields),
            "Dune",
            None,
            &[
                PathBuf::from("dl/Herbert.Dune.epub"),
                PathBuf::from("dl/Herbert.Dune.mobi"),
            ],
        );
        assert_eq!(
            directory,
            Path::new("Frank Herbert").join("Dune - Deluxe Edition (1965)")
        );
        assert_eq!(
            names,
            ["Dune - Deluxe Edition.epub", "Dune - Deluxe Edition.mobi"]
        );
        let akira = source(json!({"title":"Akira","author":"Katsuhiro Otomo"}));
        let (directory, names) = plan(
            "manga",
            Some(&akira.fields),
            "Akira",
            None,
            &[
                PathBuf::from("dl/Akira v01.cbz"),
                PathBuf::from("dl/Akira v02.cbz"),
            ],
        );
        assert_eq!(directory, PathBuf::from("Akira"));
        assert_eq!(names, ["Akira v01.cbz", "Akira v02.cbz"]);
        let hobbit = source(json!({"title":"The Hobbit","author":"J.R.R. Tolkien","year":1937}));
        let (directory, names) = plan(
            "book",
            Some(&hobbit.fields),
            "The Hobbit",
            Some("de"),
            &[PathBuf::from("dl/Der.kleine.Hobbit.epub")],
        );
        assert_eq!(
            directory,
            Path::new("J.R.R. Tolkien").join("The Hobbit (1937)")
        );
        assert_eq!(names, ["The Hobbit [de].epub"]);
    }
}
