use super::LibraryScan;
use crate::{
    books,
    jobs::{fingerprint, safe_path},
    media::file_revision,
};
use anyhow::{Context, Result};
use futures_util::StreamExt;
use serde_json::{Map, Value, json};
use std::{
    collections::{BTreeMap, HashSet},
    path::{Path, PathBuf},
    time::Duration,
};
use uuid::Uuid;

const INSPECTION_VERSION: u64 = 1;

struct Indexed {
    path: PathBuf,
    path_text: String,
    file_id: Uuid,
    fingerprint: String,
    probe: Value,
    fields: Map<String, Value>,
    snapshot: file_revision::Snapshot,
}

#[derive(sqlx::FromRow)]
struct CachedFile {
    id: Uuid,
    size: i64,
    file_revision: Option<String>,
    probe: Value,
    fingerprint: String,
}

static TITLE_FOLDER: std::sync::LazyLock<regex::Regex> =
    std::sync::LazyLock::new(|| regex::Regex::new(r"^.+\s\((?:1[5-9]|20)\d{2}\)$").unwrap());

fn title_folder(directory: &Path) -> bool {
    directory
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| TITLE_FOLDER.is_match(name))
}

fn titles_in(directory: &Path, paths: Vec<PathBuf>, comics: bool) -> Vec<Vec<PathBuf>> {
    if comics || !title_folder(directory) {
        return group(paths);
    }
    let mut members = paths;
    members.sort_by_key(|path| books::format(path).map_or(usize::MAX, books::rank));
    vec![members]
}

fn group(paths: Vec<PathBuf>) -> Vec<Vec<PathBuf>> {
    let mut groups: Vec<(String, Vec<PathBuf>)> = Vec::new();
    for path in paths {
        let title =
            books::inspect::filename_fields(Path::new(""), &path, "book")["fields"]["title"]
                .as_str()
                .unwrap_or_default()
                .to_lowercase();
        let key = if title.is_empty() {
            path.file_name()
                .map(|name| name.to_string_lossy().to_lowercase())
                .unwrap_or_default()
        } else {
            title
        };
        match groups.iter_mut().find(|(known, _)| *known == key) {
            Some((_, members)) => members.push(path),
            None => groups.push((key, vec![path])),
        }
    }
    groups
        .into_iter()
        .map(|(_, mut members)| {
            members.sort_by_key(|path| books::format(path).map_or(usize::MAX, books::rank));
            members
        })
        .collect()
}

pub(super) async fn scan(
    scan: &LibraryScan<'_>,
    paths: Vec<PathBuf>,
    seen: &mut HashSet<String>,
) -> usize {
    let id = scan.id;
    let mut directories = BTreeMap::<PathBuf, Vec<PathBuf>>::new();
    for path in paths {
        directories
            .entry(path.parent().unwrap_or(Path::new(scan.root)).to_owned())
            .or_default()
            .push(path);
    }
    let comics = matches!(scan.kind, "comic" | "manga");
    let titles: Vec<Vec<PathBuf>> = directories
        .into_iter()
        .flat_map(|(directory, paths)| titles_in(&directory, paths, comics))
        .collect();
    let discovered: usize = titles.iter().map(Vec::len).sum();
    tracing::info!(library_id=%id, discovered, "Library books discovered");
    let mut results = futures_util::stream::iter(titles)
        .map(|files| async move {
            let count = files.len();
            match tokio::time::timeout(Duration::from_secs(300), scan.book(files)).await {
                Ok(results) => results,
                Err(_) => (0..count)
                    .map(|_| Err(anyhow::anyhow!("Book indexing timed out")))
                    .collect(),
            }
        })
        .buffer_unordered(8);
    let mut processed = 0;
    let mut failed = 0;
    while let Some(batch) = results.next().await {
        for result in batch {
            processed += 1;
            match result {
                Ok(path) => {
                    seen.insert(path);
                }
                Err(_) => {
                    failed += 1;
                    tracing::warn!(library_id=%id, error_code="book_index_failed", "Book deferred; library scan continuing");
                }
            }
        }
        if processed % 100 < 8 || processed == discovered {
            tracing::info!(library_id=%id, processed, discovered, failed, "Library scan progress");
        }
    }
    failed
}

impl LibraryScan<'_> {
    async fn inspect_book(&self, path: &Path) -> Result<Indexed> {
        let state = self.state;
        let path = safe_path(Path::new(self.root), path).await?;
        let snapshot = file_revision::capture(&path).await?;
        let path_text = path.to_str().context("Invalid book path")?.to_owned();
        let format = books::format(&path).context("Unsupported book format")?;
        let old: Option<CachedFile> = sqlx::query_as(
            "SELECT id,size,file_revision,probe,fingerprint FROM media_files WHERE path=$1",
        )
        .bind(&path_text)
        .fetch_optional(&state.db)
        .await?;
        let unchanged = old.as_ref().filter(|old| {
            old.size == snapshot.size
                && old.file_revision.as_deref() == Some(snapshot.revision.as_str())
        });
        let imported = self.imported_checksums.get(&path_text);
        let fingerprint = if let Some(old) =
            unchanged.filter(|old| imported.is_none_or(|expected| expected == &old.fingerprint))
        {
            old.fingerprint.clone()
        } else if imported.is_some() {
            fingerprint(&path).await?
        } else {
            snapshot.revision.clone()
        };
        let cached = unchanged.filter(|old| {
            old.probe["book"]["version"] == INSPECTION_VERSION
                && old.probe["book"]["format"] == format
        });
        let probe = match cached {
            Some(old) => old.probe.clone(),
            None => {
                let embedded = match books::inspect::embedded(state, &path, format).await {
                    Ok(embedded) => embedded,
                    Err(_) => {
                        tracing::warn!(
                            error_code = "book_metadata_unreadable",
                            "Book indexed from its file name"
                        );
                        books::inspect::Embedded::default()
                    }
                };
                json!({
                    "format": {"format_name": "book", "size": snapshot.size.to_string()},
                    "book": {
                        "version": INSPECTION_VERSION,
                        "format": format,
                        "reader": books::reader(format).value(),
                        "pages": embedded.pages,
                        "cover": embedded.cover.is_some(),
                        "entries": embedded.page_names,
                        "fields": Value::Object(embedded.fields),
                    }
                })
            }
        };
        Ok(Indexed {
            file_id: old.as_ref().map_or_else(Uuid::new_v4, |row| row.id),
            fields: probe["book"]["fields"]
                .as_object()
                .cloned()
                .unwrap_or_default(),
            path,
            path_text,
            fingerprint,
            probe,
            snapshot,
        })
    }

    async fn book(&self, paths: Vec<PathBuf>) -> Vec<Result<String>> {
        let mut inspected = Vec::with_capacity(paths.len());
        for path in &paths {
            inspected.push(self.inspect_book(path).await);
        }
        let files: Vec<&Indexed> = inspected
            .iter()
            .filter_map(|result| result.as_ref().ok())
            .collect();
        let outcome = match files.is_empty() {
            true => Ok(()),
            false => self.publish(&files).await,
        };
        inspected
            .into_iter()
            .map(|result| {
                let indexed = result?;
                match &outcome {
                    Ok(()) => Ok(indexed.path_text),
                    Err(error) => Err(anyhow::anyhow!("{error}")),
                }
            })
            .collect()
    }

    async fn publish(&self, files: &[&Indexed]) -> Result<()> {
        let state = self.state;
        let root = Path::new(self.root);
        let primary = files[0];
        for indexed in files {
            if file_revision::capture(&indexed.path).await? != indexed.snapshot {
                crate::jobs::enqueue(
                    state,
                    "scan",
                    json!({"library_id": self.id}),
                    format!("scan:{}", self.id),
                )
                .await
                .map_err(|_| anyhow::anyhow!("Scan rescheduling failed"))?;
                tracing::warn!(
                    error_code = "media_changed_during_scan",
                    "Changed book deferred for another scan"
                );
                return Ok(());
            }
        }
        let comic = books::format(&primary.path)
            .is_some_and(|format| books::reader(format) == books::Reader::Pages);
        let kind = if self.section == Some("books/books") && comic {
            "comic"
        } else {
            self.kind
        };
        let mut filename = books::inspect::filename_fields(root, &primary.path, kind);
        let languages: Vec<Option<&str>> = files
            .iter()
            .map(|indexed| books::languages::of_file(&indexed.path, &indexed.fields))
            .collect();
        let multilingual = languages.iter().flatten().collect::<HashSet<_>>().len() > 1;
        let mut embedded = primary.fields.clone();
        for other in &files[1..] {
            for (key, value) in &other.fields {
                embedded.entry(key.clone()).or_insert_with(|| value.clone());
            }
        }
        if multilingual {
            embedded.remove("title");
            embedded.remove("language");
            if let Some((name, _)) = primary
                .path
                .parent()
                .filter(|parent| title_folder(parent))
                .and_then(|parent| parent.file_name())
                .and_then(|name| name.to_str())
                .and_then(|name| name.rsplit_once(" ("))
            {
                filename["fields"]["title"] = json!(name);
            }
        }
        let title = embedded
            .get("title")
            .and_then(Value::as_str)
            .or_else(|| filename["fields"]["title"].as_str())
            .unwrap_or("Untitled")
            .to_owned();
        let paths: Vec<&str> = files
            .iter()
            .map(|indexed| indexed.path_text.as_str())
            .collect();
        let mut tx = state.db.begin().await?;
        let existing: Option<Uuid> = sqlx::query_scalar(
            "SELECT item_id FROM media_files WHERE path=ANY($1) ORDER BY available DESC,path LIMIT 1",
        )
        .bind(&paths)
        .fetch_optional(&mut *tx)
        .await?;
        let item = existing.unwrap_or_else(Uuid::new_v4);
        sqlx::query("INSERT INTO items(id,library_id,kind,title,sort_title) VALUES($1,$2,$3,$4,lower($4)) ON CONFLICT(id) DO NOTHING")
            .bind(item)
            .bind(self.id)
            .bind(kind)
            .bind(&title)
            .execute(&mut *tx)
            .await?;
        crate::metadata::apply_sources(
            &mut tx,
            item,
            vec![
                ("file", Some(filename)),
                ("tags", Some(json!({"fields": embedded}))),
            ],
        )
        .await?;
        for (indexed, language) in files.iter().zip(&languages) {
            let mut probe = indexed.probe.clone();
            probe["book"]["language"] = json!(language);
            sqlx::query("INSERT INTO media_files(id,item_id,path,size,file_revision,fingerprint,probe) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(path) DO UPDATE SET item_id=$2,size=$4,file_revision=$5,fingerprint=$6,probe=$7,available=true")
                .bind(indexed.file_id)
                .bind(item)
                .bind(&indexed.path_text)
                .bind(indexed.snapshot.size)
                .bind(&indexed.snapshot.revision)
                .bind(&indexed.fingerprint)
                .bind(&probe)
                .execute(&mut *tx)
                .await?;
        }
        books::index::sync(&mut tx, item).await?;
        tx.commit().await?;
        let cover = files
            .iter()
            .find(|indexed| indexed.probe["book"]["cover"] == true)
            .unwrap_or(&primary);
        if let Some(artwork) = self.artwork
            && artwork
                .refresh(
                    state,
                    item,
                    root,
                    crate::artwork::source::Media {
                        path: &cover.path,
                        probe: &cover.probe,
                        revision: &cover.snapshot.revision,
                    },
                    self.images,
                )
                .await
                .is_err()
        {
            tracing::warn!(
                error_code = "artwork_unavailable",
                "Book cover excluded from scan"
            );
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_title_folder_holds_one_book_in_every_language() {
        let folder = Path::new("/books/J.R.R. Tolkien/The Hobbit (1937)");
        assert_eq!(
            titles_in(
                folder,
                vec![
                    folder.join("Der Hobbit.pdf"),
                    folder.join("The Hobbit [en].epub")
                ],
                false
            ),
            vec![vec![
                folder.join("The Hobbit [en].epub"),
                folder.join("Der Hobbit.pdf")
            ]]
        );
        let shelf = Path::new("/books/J.R.R. Tolkien");
        assert_eq!(
            titles_in(
                shelf,
                vec![shelf.join("Der Hobbit.epub"), shelf.join("The Hobbit.epub")],
                false
            )
            .len(),
            2
        );
        let series = Path::new("/comics/Saga (2012)");
        assert_eq!(
            titles_in(
                series,
                vec![series.join("Saga 01.cbz"), series.join("Saga 02.cbz")],
                true
            )
            .len(),
            2
        );
    }

    #[test]
    fn formats_of_one_title_share_an_item_in_preference_order() {
        let groups = group(vec![
            PathBuf::from("/books/Dune.pdf"),
            PathBuf::from("/books/Frank Herbert - Dune.epub"),
            PathBuf::from("/books/Children of Dune.mobi"),
        ]);
        assert_eq!(
            groups,
            vec![
                vec![
                    PathBuf::from("/books/Frank Herbert - Dune.epub"),
                    PathBuf::from("/books/Dune.pdf")
                ],
                vec![PathBuf::from("/books/Children of Dune.mobi")]
            ]
        );
    }
}
