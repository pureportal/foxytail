use super::models::ArtworkKind;

pub(crate) fn sql(kind: ArtworkKind) -> String {
    let (_, alias, _) = kind.relation();
    let kind = kind.value();
    format!(
        "(SELECT jsonb_build_object('kind',link.target_kind,'id',link.target_id,'fingerprint',link.fingerprint,'backdrop_fingerprint',link.backdrop_fingerprint) FROM artwork_links link JOIN artwork_blobs blob USING(library_id,fingerprint) WHERE link.target_kind='{kind}' AND link.target_id={alias}.id AND link.library_id={alias}.library_id AND blob.ready AND (link.credit IS NULL OR NOT l.protected))"
    )
}
