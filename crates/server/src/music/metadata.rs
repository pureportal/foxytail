use anyhow::{Result, ensure};
use serde_json::{Value, json};
use uuid::Uuid;

#[derive(Debug, PartialEq)]
pub struct Credit {
    pub name: String,
    pub role: &'static str,
    pub position: i32,
    pub joinphrase: String,
    pub external_id: Option<Uuid>,
    pub identity_review: bool,
    pub canonical_name: Option<String>,
}

pub fn normalized(value: &str) -> String {
    value
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

pub fn text(value: &Value, field: &str, limit: usize) -> Result<Option<String>> {
    let Some(value) = value.get(field).filter(|value| !value.is_null()) else {
        return Ok(None);
    };
    let value = value
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("Invalid music text"))?
        .trim();
    ensure!(
        value.len() <= limit && !value.chars().any(char::is_control),
        "Invalid music text"
    );
    Ok((!value.is_empty()).then(|| value.to_owned()))
}

pub fn identity(value: Option<&Value>) -> (Option<Uuid>, bool) {
    let Some(value) = value.filter(|value| !value.is_null() && value.as_str() != Some("")) else {
        return (None, false);
    };
    let id = value.as_str().and_then(|value| Uuid::parse_str(value).ok());
    (id, id.is_none())
}

pub fn reference(value: &Value, ids: &Value, field: &str, entity: &str) -> (Option<Uuid>, bool) {
    let reference = ids.get(format!("musicbrainz:{entity}")).or_else(|| {
        ids.get("musicbrainz")
            .filter(|id| id["entity"] == entity || entity == "recording" && id["entity"] == "song")
    });
    identity(
        value
            .get(field)
            .or_else(|| reference.and_then(|id| id.get("id"))),
    )
}

pub fn credits(value: &Value) -> Result<Vec<Credit>> {
    let mut result = Vec::new();
    for role in [
        "artist",
        "album_artist",
        "composer",
        "performer",
        "conductor",
        "producer",
    ] {
        if let Some(credits) = value
            .get(format!("{role}_credits"))
            .filter(|value| !value.is_null())
        {
            let credits = credits
                .as_array()
                .ok_or_else(|| anyhow::anyhow!("Invalid music credits"))?;
            ensure!(credits.len() <= 100, "Too many music credits");
            for (position, credit) in credits.iter().enumerate() {
                let name = text(credit, "name", 300)?
                    .ok_or_else(|| anyhow::anyhow!("Missing credit name"))?;
                let (external_id, identity_review) = identity(credit.get("artist_id"));
                let joinphrase = credit
                    .get("joinphrase")
                    .filter(|value| !value.is_null())
                    .map(|value| {
                        value
                            .as_str()
                            .ok_or_else(|| anyhow::anyhow!("Invalid credit joinphrase"))
                    })
                    .transpose()?
                    .unwrap_or("");
                ensure!(
                    joinphrase.len() <= 30 && !joinphrase.chars().any(char::is_control),
                    "Invalid credit joinphrase"
                );
                result.push(Credit {
                    name,
                    role,
                    position: position as i32,
                    joinphrase: joinphrase.into(),
                    external_id,
                    identity_review,
                    canonical_name: text(credit, "canonical_name", 300)?,
                });
            }
        } else if let Some(name) = text(value, role, 300)? {
            let field = match role {
                "artist" => Some("musicbrainz_artistid"),
                "album_artist" => Some("musicbrainz_albumartistid"),
                _ => None,
            };
            let (external_id, identity_review) = identity(field.and_then(|field| value.get(field)));
            result.push(Credit {
                name,
                role,
                position: 0,
                joinphrase: String::new(),
                external_id,
                identity_review,
                canonical_name: None,
            });
        }
    }
    Ok(result)
}

pub fn position(value: &Value, field: &str) -> Result<(Option<i32>, Option<String>)> {
    let Some(value) = value.get(field).filter(|value| !value.is_null()) else {
        return Ok((None, None));
    };
    let label = if let Some(value) = value.as_str() {
        value.trim().to_owned()
    } else if let Some(value) = value.as_u64() {
        value.to_string()
    } else {
        anyhow::bail!("Invalid music position");
    };
    ensure!(
        label.len() <= 32 && !label.chars().any(char::is_control),
        "Invalid music position"
    );
    let number = label
        .split('/')
        .next()
        .and_then(|value| value.trim().parse::<i32>().ok())
        .filter(|value| (1..=9999).contains(value));
    Ok((number, (!label.is_empty()).then_some(label)))
}

pub(crate) fn counted_position(value: Option<&str>) -> Option<(u32, u32)> {
    let (number, total) = value?.split_once('/')?;
    let number = number.parse::<u32>().ok()?;
    let total = total.parse::<u32>().ok()?;
    (number > 0 && number <= total && total <= 10000).then_some((number, total))
}

pub fn sort_position(label: &str) -> String {
    let mut result = String::new();
    let mut digits = String::new();
    for character in label.to_lowercase().chars().chain(std::iter::once('\0')) {
        if character.is_ascii_digit() {
            digits.push(character);
            continue;
        }
        if !digits.is_empty() {
            let significant = digits.trim_start_matches('0');
            result.push_str(&format!(
                "{:0>32}",
                if significant.is_empty() {
                    "0"
                } else {
                    significant
                }
            ));
            digits.clear();
        }
        if character != '\0' {
            result.push(character);
        }
    }
    result
}

pub fn year(value: &Value) -> Result<Option<i32>> {
    if let Some(year) = value.get("year").filter(|year| !year.is_null()) {
        let year = year
            .as_i64()
            .or_else(|| year.as_str().and_then(|year| year.parse().ok()))
            .filter(|year| (1..=9999).contains(year))
            .ok_or_else(|| anyhow::anyhow!("Invalid music year"))?;
        return Ok(Some(year as i32));
    }
    Ok(None)
}

pub fn genres(value: &Value) -> Vec<String> {
    let mut genres: Vec<String> = Vec::new();
    for genre in value["genre"]
        .as_str()
        .into_iter()
        .flat_map(|text| text.split([';', '/', ',', '|']))
        .map(str::trim)
    {
        let numeric = genre
            .chars()
            .all(|character| character.is_ascii_digit() || matches!(character, '(' | ')'));
        if numeric || genre.len() > 60 || genre.chars().any(char::is_control) {
            continue;
        }
        if !genres.iter().any(|known| known.eq_ignore_ascii_case(genre)) {
            genres.push(genre.to_owned());
        }
    }
    genres.truncate(10);
    genres
}

pub fn validate(value: &Value) -> Result<()> {
    credits(value)?;
    position(value, "track")?;
    position(value, "disc")?;
    year(value)?;
    for field in [
        "album",
        "edition",
        "catalog_number",
        "label",
        "recording_title",
    ] {
        text(value, field, 300)?;
    }
    Ok(())
}

pub fn group_key(value: &Value, album: &str, credits: &[Credit]) -> String {
    let album_artists = credits
        .iter()
        .filter(|credit| credit.role == "album_artist")
        .collect::<Vec<_>>();
    let compilation = value["compilation"] == true || value["compilation"] == "1";
    let artists = if !album_artists.is_empty() {
        album_artists
    } else if compilation {
        Vec::new()
    } else {
        credits
            .iter()
            .filter(|credit| credit.role == "artist")
            .collect()
    };
    json!([
        normalized(album),
        artists
            .iter()
            .map(|credit| credit
                .external_id
                .map(|id| id.to_string())
                .unwrap_or_else(|| normalized(&credit.name)))
            .collect::<Vec<_>>()
    ])
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn music_credits_preserve_joinphrases_and_literal_names() {
        let value = json!({"artist_credits":[{"name":"Artist one","joinphrase":" & "},{"name":"Artist two"}],"album_artist":"Compilation artist","composer":"AC/DC"});
        let parsed = credits(&value).unwrap();
        assert_eq!(parsed.len(), 4);
        assert_eq!(parsed[0].joinphrase, " & ");
        assert_eq!(parsed[3].name, "AC/DC");
        assert_eq!(parsed[3].role, "composer");
        assert!(
            credits(&json!({"artist_credits":[{"name":"Missing","artist_id":"invalid"}]})).unwrap()
                [0]
            .identity_review
        );
    }
    #[test]
    fn genre_tags_split_into_distinct_names() {
        assert_eq!(
            genres(&json!({"genre":"Rock; Alternative / rock,Indie|(17)"})),
            ["Rock", "Alternative", "Indie"]
        );
        assert!(genres(&json!({})).is_empty());
    }
    #[test]
    fn track_positions_keep_missing_values_and_sort_vinyl_labels_naturally() {
        assert_eq!(
            position(&json!({"track":"2/12"}), "track").unwrap().0,
            Some(2)
        );
        assert_eq!(position(&json!({}), "disc").unwrap(), (None, None));
        assert_eq!(
            position(&json!({"track":"A10"}), "track").unwrap(),
            (None, Some("A10".into()))
        );
        assert!(sort_position("A2") < sort_position("A10"));
        assert_eq!(identity(Some(&json!("invalid"))), (None, true));
        assert!(validate(&json!({"artist_credits":[{"name":"a\nb"}]})).is_err());
    }
}
