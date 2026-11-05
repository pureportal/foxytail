use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RelatedField {
    Cast,
    Crew,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
}

pub fn selection<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<RelatedFilter>, D::Error> {
    let encoded = String::deserialize(deserializer)?;
    let mut filter: RelatedFilter =
        serde_json::from_str(&encoded).map_err(serde::de::Error::custom)?;
    let valid = |value: &str| {
        !value.trim().is_empty()
            && value.chars().count() <= 300
            && !value.chars().any(char::is_control)
    };
    if !valid(&filter.value)
        || match filter.field {
            RelatedField::Crew => !filter.role.as_deref().is_some_and(valid),
            _ => filter.role.is_some(),
        }
    {
        return Err(serde::de::Error::custom("Invalid related title filter"));
    }
    filter.value = filter.value.trim().to_owned();
    filter.role = filter.role.map(|role| role.trim().to_owned());
    Ok(Some(filter))
}

pub fn condition(entity: &str, external_ids: &str, parameter: &str) -> String {
    let field = format!("({parameter}::jsonb->>'field')");
    let value = format!("lower({parameter}::jsonb->>'value')");
    format!(
        "({parameter}::jsonb IS NULL OR EXISTS(
            SELECT 1 FROM title_details d
            WHERE d.provider='tmdb' AND d.entity='{entity}'
            AND d.provider_id={external_ids}->'tmdb:{entity}'->>'id' AND NOT l.protected
            AND CASE
                WHEN {field} IN ('cast','crew') THEN EXISTS(
                    SELECT 1 FROM jsonb_array_elements(coalesce(d.details->{field},'[]')) person
                    WHERE lower(person->>'name')={value}
                    AND ({field}='cast' OR lower(person->>'role')=lower({parameter}::jsonb->>'role')))
                WHEN {field} IN ('studios','networks','countries') THEN EXISTS(
                    SELECT 1 FROM jsonb_array_elements_text(coalesce(d.details->{field},'[]')) entry
                    WHERE lower(entry)={value})
                ELSE lower(d.details->>{field})={value}
            END))"
    )
}
