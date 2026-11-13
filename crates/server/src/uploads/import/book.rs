use super::{Outcome, Pending, publish};
use crate::{
    AppState,
    acquisition_import::{book, destination::available_name},
    books::models::BookCategory,
    catalog::destinations::{self, Title},
    jobs,
};
use anyhow::Result;
use serde_json::{Map, Value, json};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};
use uuid::Uuid;

fn filing_fields(kind: &str, fields: &Map<String, Value>) -> Value {
    let comics = matches!(kind, "comic" | "manga");
    let title = comics
        .then(|| fields.get("series"))
        .flatten()
        .or_else(|| fields.get("title"))
        .and_then(Value::as_str);
    json!({
        "title": title,
        "author": fields.get("authors").and_then(|authors| authors.get(0)),
        "year": fields.get("year"),
    })
}

pub(super) async fn import(
    state: &AppState,
    id: Uuid,
    pending: &Pending,
    source: &Path,
    category: BookCategory,
) -> Result<Outcome> {
    let Some(format) = crate::books::format(source) else {
        return Ok(Outcome::Attention("unsupported_media"));
    };
    let Ok(embedded) = crate::books::inspect::embedded(state, source, format).await else {
        return Ok(Outcome::Attention("unsupported_media"));
    };
    let kind = category.value();
    let mut connection = state.db.acquire().await?;
    let Ok(destination) = destinations::resolve(
        &mut connection,
        pending.profile_id,
        &Title {
            kind,
            protected: false,
            source: None,
        },
    )
    .await
    else {
        return Ok(Outcome::Attention("library_folder_unavailable"));
    };
    let root: String = sqlx::query_scalar("SELECT path FROM library_folders WHERE id=$1")
        .bind(destination.folder)
        .fetch_one(&mut *connection)
        .await?;
    drop(connection);
    let fallback = Path::new(&pending.name)
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("Untitled");
    let fields = filing_fields(kind, &embedded.fields);
    let (relative, names) = book::plan(kind, Some(&fields), fallback, None, &[source.to_owned()]);
    let root = PathBuf::from(root);
    let directory = root.join(relative);
    let fingerprint = jobs::fingerprint(source).await?;
    let name = available_name(&directory, names[0].clone(), &fingerprint, &HashMap::new()).await?;
    publish(
        state,
        id,
        pending,
        source,
        destination.library,
        &root,
        directory.join(name),
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn comics_are_filed_by_series_and_books_by_title_and_first_author() {
        let fields = json!({"title":"The Highway","series":"Akira","authors":["Katsuhiro Otomo","Someone"],"year":1984});
        let fields = fields.as_object().unwrap();
        assert_eq!(
            filing_fields("manga", fields),
            json!({"title":"Akira","author":"Katsuhiro Otomo","year":1984})
        );
        assert_eq!(filing_fields("book", fields)["title"], "The Highway");
        assert_eq!(
            filing_fields("comic", &Map::new()),
            json!({"title":null,"author":null,"year":null})
        );
    }
}
