use serde_json::Value;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

fn strings(value: &Value) -> Vec<String> {
    value
        .as_array()
        .map(|values| {
            values
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_owned)
                .collect()
        })
        .unwrap_or_default()
}

pub fn sort_title(title: &str) -> String {
    let lower = title.trim().to_lowercase();
    [
        "the ", "a ", "an ", "der ", "die ", "das ", "le ", "la ", "les ",
    ]
    .iter()
    .find_map(|article| lower.strip_prefix(article).map(str::to_owned))
    .unwrap_or(lower)
}

pub fn sort_author(author: &str) -> String {
    let author = author.trim().to_lowercase();
    match author.rsplit_once(' ') {
        Some((first, last)) => format!("{last} {first}"),
        None => author,
    }
}

fn author_words(author: &str) -> Vec<String> {
    let author = match author.split_once(',') {
        Some((last, first)) if !first.trim().is_empty() => format!("{first} {last}"),
        _ => author.to_owned(),
    };
    author
        .to_lowercase()
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_owned)
        .collect()
}

pub fn same_author(left: &str, right: &str) -> bool {
    let left = author_words(left);
    !left.is_empty() && left == author_words(right)
}

pub async fn sync(tx: &mut Transaction<'_, Postgres>, item: Uuid) -> anyhow::Result<()> {
    let row: Option<(String, Uuid, String, Value)> =
        sqlx::query_as("SELECT kind,library_id,title,metadata FROM items WHERE id=$1")
            .bind(item)
            .fetch_optional(&mut **tx)
            .await?;
    let Some((kind, library, title, metadata)) = row.filter(|row| super::is_book_kind(&row.0))
    else {
        sqlx::query("DELETE FROM book_entries WHERE item_id=$1")
            .bind(item)
            .execute(&mut **tx)
            .await?;
        return Ok(());
    };
    let authors = strings(&metadata["authors"]);
    let series = metadata["series"]
        .as_str()
        .map(str::trim)
        .filter(|series| !series.is_empty());
    sqlx::query("INSERT INTO book_entries(item_id,library_id,category,title,sort_title,authors,sort_author,series,volume,year,languages,genres) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,ARRAY(SELECT DISTINCT f.probe->'book'->>'language' FROM media_files f WHERE f.item_id=$1 AND f.available AND f.probe->'book'->>'language' IS NOT NULL ORDER BY 1),$11) ON CONFLICT(item_id) DO UPDATE SET library_id=excluded.library_id,category=excluded.category,title=excluded.title,sort_title=excluded.sort_title,authors=excluded.authors,sort_author=excluded.sort_author,series=excluded.series,volume=excluded.volume,year=excluded.year,languages=excluded.languages,genres=excluded.genres")
        .bind(item)
        .bind(library)
        .bind(super::category(&kind, &metadata))
        .bind(&title)
        .bind(sort_title(&title))
        .bind(&authors)
        .bind(authors.first().map(|author| sort_author(author)).unwrap_or_default())
        .bind(series)
        .bind(metadata["volume"].as_f64().filter(|volume| volume.is_finite()))
        .bind(metadata["year"].as_i64().and_then(|year| i32::try_from(year).ok()))
        .bind(strings(&metadata["genres"]))
        .execute(&mut **tx)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorting_ignores_articles_and_orders_authors_by_surname() {
        assert_eq!(
            sort_title("The Left Hand of Darkness"),
            "left hand of darkness"
        );
        assert_eq!(sort_title("Der Process"), "process");
        assert_eq!(sort_author("Ursula K. Le Guin"), "guin ursula k. le");
        assert_eq!(sort_author("Moebius"), "moebius");
    }

    #[test]
    fn authors_match_in_either_name_order() {
        assert!(same_author("Martin, Robert C.", "Robert C. Martin"));
        assert!(same_author("J.R.R. Tolkien", "j. r. r. tolkien"));
        assert!(!same_author("Robert C. Martin", "Robert Martin"));
        assert!(!same_author("", ""));
    }
}
