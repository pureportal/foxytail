use crate::manifest::{Manifest, subject_filename};
use anyhow::{Result, ensure};
use std::sync::atomic::{AtomicU64, Ordering};

const OPTIONAL_EXTENSIONS: [&str; 10] = [
    "nfo", "sfv", "srr", "srs", "jpg", "jpeg", "png", "txt", "url", "nzb",
];

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Role {
    Content,
    Recovery,
    Optional,
}

impl Role {
    pub fn of(name: &str) -> Self {
        let extension = name
            .rsplit_once('.')
            .map(|(_, extension)| extension.to_ascii_lowercase());
        match extension.as_deref() {
            Some("par2") => Self::Recovery,
            Some(extension) if OPTIONAL_EXTENSIONS.contains(&extension) => Self::Optional,
            _ => Self::Content,
        }
    }
}

pub struct Damage {
    capacity: Option<u64>,
    missing: AtomicU64,
}

impl Damage {
    pub fn new(manifest: &Manifest) -> Self {
        let mut recovery_bytes = 0;
        let mut has_recovery = false;
        let mut identified = true;
        for file in &manifest.files {
            match subject_filename(&file.subject).map(|name| Role::of(&name)) {
                Some(Role::Recovery) => {
                    has_recovery = true;
                    recovery_bytes += file
                        .segments
                        .iter()
                        .map(|segment| segment.bytes)
                        .sum::<u64>();
                }
                Some(_) => {}
                None => identified = false,
            }
        }
        Self {
            capacity: (has_recovery || identified).then_some(recovery_bytes),
            missing: AtomicU64::new(0),
        }
    }

    pub fn record(&self, role: Option<Role>, bytes: u64) -> Result<()> {
        if role == Some(Role::Optional) {
            return Ok(());
        }
        let missing = self.missing.fetch_add(bytes, Ordering::Relaxed) + bytes;
        ensure!(
            self.capacity.is_none_or(|capacity| missing <= capacity),
            "Articles are missing on the news server and cannot be repaired"
        );
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(files: &[(&str, u64)]) -> Manifest {
        Manifest {
            title: None,
            password: None,
            files: files
                .iter()
                .map(|(subject, bytes)| crate::manifest::NzbFile {
                    subject: (*subject).into(),
                    segments: vec![crate::manifest::Segment {
                        number: 1,
                        bytes: *bytes,
                        message_id: "a@b".into(),
                    }],
                })
                .collect(),
        }
    }

    #[test]
    fn roles_follow_the_file_extension() {
        assert_eq!(Role::of("Movie.2025.NFO"), Role::Optional);
        assert_eq!(Role::of("movie.vol03+04.par2"), Role::Recovery);
        assert_eq!(Role::of("movie.part01.rar"), Role::Content);
        assert_eq!(
            Role::of("04fa03dc-6baa-4632-98fb-46b29d4e6ec3"),
            Role::Content
        );
    }

    #[test]
    fn stops_once_missing_articles_exceed_the_recovery_data() {
        let damage = Damage::new(&manifest(&[
            ("\"movie.mkv\" yEnc (1/1)", 1000),
            ("\"movie.nfo\" yEnc (1/1)", 10),
            ("\"movie.vol00+01.par2\" yEnc (1/1)", 100),
        ]));
        damage.record(Some(Role::Optional), 10).unwrap();
        damage.record(Some(Role::Content), 60).unwrap();
        damage.record(Some(Role::Recovery), 40).unwrap();
        assert!(damage.record(Some(Role::Content), 1).is_err());
    }

    #[test]
    fn releases_without_recovery_data_stop_at_the_first_missing_article() {
        let damage = Damage::new(&manifest(&[("\"movie.mkv\" yEnc (1/1)", 1000)]));
        assert!(damage.record(Some(Role::Content), 1).is_err());
    }

    #[test]
    fn unidentified_releases_keep_downloading() {
        let damage = Damage::new(&manifest(&[("abcdef", 1000)]));
        damage.record(None, 1000).unwrap();
    }
}
