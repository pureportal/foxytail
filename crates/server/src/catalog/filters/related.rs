use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RelatedField {
    Studios,
    Networks,
    Countries,
    Collection,
    OriginalLanguage,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct RelatedFilter {
    pub field: RelatedField,
    pub value: String,
}

pub fn selection<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<RelatedFilter>, D::Error> {
    let encoded = String::deserialize(deserializer)?;
    let mut filter: RelatedFilter =
        serde_json::from_str(&encoded).map_err(serde::de::Error::custom)?;
    if filter.value.trim().is_empty()
        || filter.value.chars().count() > 300
        || filter.value.chars().any(char::is_control)
    {
        return Err(serde::de::Error::custom("Invalid related title filter"));
    }
    filter.value = filter.value.trim().to_owned();
    Ok(Some(filter))
}

pub fn condition(entity: &str, external_ids: &str, parameter: &str) -> String {
    let field = format!("({parameter}::jsonb->>'field')");
    let value = format!("lower({parameter}::jsonb->>'value')");
    format!(
        "({parameter}::jsonb IS NULL OR EXISTS(
            SELECT 1 FROM title_details d
            WHERE d.provider='tmdb' AND d.entity='{entity}'
            AND d.provider_id={external_ids}->'tmdb:{entity}'->>'id'
            AND CASE
                WHEN {field} IN ('studios','networks','countries') THEN EXISTS(
                    SELECT 1 FROM jsonb_array_elements_text(coalesce(d.details->{field},'[]')) entry
                    WHERE lower(entry)={value})
                ELSE lower(d.details->>{field})={value}
            END))"
    )
}
