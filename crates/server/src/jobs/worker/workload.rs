#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Workload {
    Playback,
    Control,
    Provider,
    Artwork,
    Library,
    Maintenance,
    Recovery,
}

impl Workload {
    pub const ALL: [Self; 7] = [
        Self::Playback,
        Self::Control,
        Self::Provider,
        Self::Artwork,
        Self::Library,
        Self::Maintenance,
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
            Self::Recovery => "recovery",
        }
    }
}
