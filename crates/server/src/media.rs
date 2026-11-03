use std::path::Path;

pub(crate) mod chapters;
pub(crate) mod disk;
pub(crate) mod file_revision;
pub(crate) mod input;
pub(crate) mod lyrics;
pub(crate) mod source;
pub(crate) mod subtitles;

pub(crate) fn supported_file(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| {
            matches!(
                extension.to_ascii_lowercase().as_str(),
                "mkv"
                    | "mp4"
                    | "m4v"
                    | "avi"
                    | "mov"
                    | "webm"
                    | "ts"
                    | "mp3"
                    | "flac"
                    | "m4a"
                    | "aac"
                    | "ogg"
                    | "opus"
                    | "wav"
            )
        })
}
