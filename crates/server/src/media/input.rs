use serde_json::Value;

const FORMATS: &str =
    "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi,mpegts,mpeg,mp3,flac,aac,ogg,wav,srt,webvtt,ass";

pub(crate) const ARGUMENTS: &[&str] = &[
    "-protocol_whitelist",
    "file,pipe",
    "-format_whitelist",
    FORMATS,
];

pub(crate) fn supported(probe: &Value) -> bool {
    probe["format"]["format_name"]
        .as_str()
        .is_some_and(|formats| {
            !formats.is_empty()
                && formats
                    .split(',')
                    .all(|format| FORMATS.split(',').any(|allowed| format == allowed))
        })
}
