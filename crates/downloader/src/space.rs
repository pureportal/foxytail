use serde::Serialize;
use std::path::Path;

const GIGABYTE: u64 = 1_000_000_000;
const SMALLEST_BUFFER: u64 = 5 * GIGABYTE;
const LARGEST_BUFFER: u64 = 50 * GIGABYTE;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DiskSpace {
    pub available: u64,
    pub total: u64,
}

impl DiskSpace {
    pub fn buffer(self) -> u64 {
        (self.total / 50).clamp(SMALLEST_BUFFER, LARGEST_BUFFER)
    }

    pub(crate) fn room(self) -> u64 {
        self.available.saturating_sub(self.buffer())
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

pub(crate) fn forecast(space: DiskSpace, demands: impl IntoIterator<Item = Demand>) -> Forecast {
    let mut room = space.room();
    let mut forecast = Forecast {
        total: space.total,
        available: space.available,
        buffer: space.buffer(),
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
    fn the_buffer_grows_with_the_disk_within_limits() {
        let buffer = |total| {
            DiskSpace {
                available: 0,
                total,
            }
            .buffer()
        };
        assert_eq!(buffer(100 * GIGABYTE), SMALLEST_BUFFER);
        assert_eq!(buffer(1000 * GIGABYTE), 20 * GIGABYTE);
        assert_eq!(buffer(10_000 * GIGABYTE), LARGEST_BUFFER);
    }

    #[test]
    fn downloads_fit_while_their_peak_stays_above_the_buffer() {
        let forecast = forecast(DISK, [20, 20, 30, 5].map(download));
        assert_eq!(forecast.buffer, 20 * GIGABYTE);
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
        let forecast = forecast(DISK, [started]);
        assert_eq!((forecast.fitting, forecast.planned), (1, 25 * GIGABYTE));
    }
}
