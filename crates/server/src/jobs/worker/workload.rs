#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Workload {
    Playback,
    Subtitles,
    Control,
    Provider,
    Artwork,
    Library,
    Maintenance,
    Assistant,
    Analysis,
    Recovery,
}

impl Workload {
    pub const ALL: [Self; 10] = [
        Self::Playback,
        Self::Subtitles,
        Self::Control,
        Self::Provider,
        Self::Artwork,
        Self::Library,
        Self::Maintenance,
        Self::Assistant,
        Self::Analysis,
        Self::Recovery,
    ];

    pub(super) fn unbounded(self) -> bool {
        matches!(self, Self::Playback | Self::Subtitles)
    }

    pub(super) fn value(self) -> &'static str {
        match self {
            Self::Playback => "playback",
            Self::Subtitles => "subtitles",
            Self::Control => "control",
            Self::Provider => "provider",
            Self::Artwork => "artwork",
            Self::Library => "library",
            Self::Maintenance => "maintenance",
            Self::Assistant => "assistant",
            Self::Analysis => "analysis",
            Self::Recovery => "recovery",
        }
    }
}
