use serde::Serialize;
use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DiskSpace {
    pub available: u64,
    pub total: u64,
}

impl DiskSpace {
    pub(crate) fn room(self, keep_free: u64) -> u64 {
        self.available.saturating_sub(keep_free)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Forecast {
    pub total: u64,
    pub available: u64,
    pub buffer: u64,
    pub planned: u64,
    pub fitting: usize,
    pub waiting: usize,
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Demand {
    pub size: u64,
    pub stored: u64,
}

impl Demand {
    pub(crate) fn peak(self) -> u64 {
        self.size.saturating_mul(2).saturating_sub(self.stored)
    }

    fn kept(self) -> u64 {
        self.size.saturating_sub(self.stored)
    }
}

pub(crate) fn forecast(
    space: DiskSpace,
    keep_free: u64,
    demands: impl IntoIterator<Item = Demand>,
) -> Forecast {
    let mut room = space.room(keep_free);
    let mut forecast = Forecast {
        total: space.total,
        available: space.available,
        buffer: keep_free,
        planned: 0,
        fitting: 0,
        waiting: 0,
    };
    for demand in demands {
        if demand.peak() <= room {
            room -= demand.kept();
            forecast.planned += demand.kept();
            forecast.fitting += 1;
        } else {
            forecast.waiting += 1;
        }
    }
    forecast
}

pub(crate) fn stored_bytes(path: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(path) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.file_type() {
            Ok(kind) if kind.is_dir() => stored_bytes(&entry.path()),
            _ => entry.metadata().map_or(0, |metadata| metadata.len()),
        })
        .sum()
}

#[cfg(test)]
mod tests {
    use super::*;

    const GIGABYTE: u64 = 1_000_000_000;
    const KEEP_FREE: u64 = 20 * GIGABYTE;
    const DISK: DiskSpace = DiskSpace {
        available: 100 * GIGABYTE,
        total: 1000 * GIGABYTE,
    };

    fn download(size: u64) -> Demand {
        Demand {
            size: size * GIGABYTE,
            stored: 0,
        }
    }

    #[test]
    fn downloads_fit_while_their_peak_leaves_the_kept_space_free() {
        let forecast = forecast(DISK, KEEP_FREE, [20, 20, 30, 5].map(download));
        assert_eq!(forecast.buffer, KEEP_FREE);
        assert_eq!(forecast.fitting, 3);
        assert_eq!(forecast.waiting, 1);
        assert_eq!(forecast.planned, 45 * GIGABYTE);
    }

    #[test]
    fn bytes_already_on_disk_count_towards_a_download() {
        let started = Demand {
            size: 45 * GIGABYTE,
            stored: 20 * GIGABYTE,
        };
        assert_eq!(started.peak(), 70 * GIGABYTE);
        let forecast = forecast(DISK, KEEP_FREE, [started]);
        assert_eq!((forecast.fitting, forecast.planned), (1, 25 * GIGABYTE));
    }
}
