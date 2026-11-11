#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Workload {
    Playback,
    Control,
    Provider,
    Artwork,
    Library,
    Maintenance,
    Assistant,
    Recovery,
}

impl Workload {
    pub const ALL: [Self; 8] = [
        Self::Playback,
        Self::Control,
        Self::Provider,
        Self::Artwork,
        Self::Library,
        Self::Maintenance,
        Self::Assistant,
        Self::Recovery,
    ];

    pub(super) fn value(self) -> &'static str {
        match self {
            Self::Playback => "playback",
            Self::Control => "control",
            Self::Provider => "provider",
            Self::Artwork => "artwork",
            Self::Library => "library",
            Self::Maintenance => "maintenance",
            Self::Assistant => "assistant",
            Self::Recovery => "recovery",
        }
    }
}
