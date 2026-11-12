use serde_json::{Map, Value, json};

pub fn fields(tags: &Value, duration: &Value) -> Value {
    let normalized = tags
        .as_object()
        .into_iter()
        .flatten()
        .map(|(key, value)| (key.to_ascii_lowercase(), value))
        .collect::<std::collections::BTreeMap<_, _>>();
    let mut fields = Map::from_iter([
        ("tags".into(), tags.clone()),
        ("duration".into(), duration.clone()),
    ]);
    for (field, names) in [
        ("title", &["title"][..]),
        ("artist", &["artist"][..]),
        ("album", &["album"][..]),
        (
            "album_artist",
            &["album_artist", "albumartist", "album artist"][..],
        ),
        ("track", &["track", "tracknumber"][..]),
        ("disc", &["disc", "discnumber"][..]),
        ("composer", &["composer"][..]),
        ("performer", &["performer"][..]),
        ("conductor", &["conductor"][..]),
        ("producer", &["producer"][..]),
        ("edition", &["edition", "version"][..]),
        ("catalog_number", &["catalog_number", "catalognumber"][..]),
        ("label", &["label", "publisher"][..]),
        ("genre", &["genre"][..]),
        ("release_date", &["date", "year"][..]),
        ("compilation", &["compilation", "cpil"][..]),
        ("musicbrainz_artistid", &["musicbrainz_artistid"][..]),
        (
            "musicbrainz_albumartistid",
            &["musicbrainz_albumartistid"][..],
        ),
        (
            "musicbrainz_recordingid",
            &["musicbrainz_trackid", "musicbrainz_recordingid"][..],
        ),
        (
            "musicbrainz_releaseid",
            &["musicbrainz_albumid", "musicbrainz_releaseid"][..],
        ),
        (
            "musicbrainz_releasegroupid",
            &["musicbrainz_releasegroupid"][..],
        ),
    ] {
        if let Some(value) = names.iter().find_map(|name| normalized.get(*name)) {
            fields.insert(field.into(), (*value).clone());
        }
    }
    if let Some(year) = fields
        .get("release_date")
        .and_then(Value::as_str)
        .and_then(|date| date.split('-').next()?.parse::<i32>().ok())
        .filter(|year| (1..=9999).contains(year))
    {
        fields.insert("year".into(), json!(year));
    }
    json!(fields)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_tag_names_preserve_raw_metadata_and_music_identities() {
        let raw = json!({"ARTIST":"AC/DC","ALBUMARTIST":"Compilation credit","TRACKNUMBER":"2/12","DISCNUMBER":"1/2","MUSICBRAINZ_TRACKID":"recording"});
        let mapped = fields(&raw, &json!("23.5"));
        assert_eq!(mapped["artist"], "AC/DC");
        assert_eq!(mapped["album_artist"], "Compilation credit");
        assert_eq!(mapped["track"], "2/12");
        assert_eq!(mapped["musicbrainz_recordingid"], "recording");
        assert_eq!(mapped["tags"], raw);
    }
}
