use serde::Serialize;
use std::time::Duration;

const CPU_SAMPLE: Duration = Duration::from_millis(250);

#[derive(Serialize, utoipa::ToSchema)]
#[schema(rename_all = "camelCase")]
pub struct ServerLoad {
    pub cpu: Option<f64>,
    pub cores: u32,
    pub load: Option<f64>,
    pub memory_used: Option<u64>,
    pub memory_total: Option<u64>,
}

struct CpuTimes {
    busy: u64,
    total: u64,
}

fn cpu_times(stat: &str) -> Option<CpuTimes> {
    let values: Vec<u64> = stat
        .lines()
        .next()?
        .strip_prefix("cpu ")?
        .split_whitespace()
        .take(8)
        .map(str::parse)
        .collect::<Result<_, _>>()
        .ok()?;
    let idle = values.get(3)? + values.get(4).copied().unwrap_or(0);
    let total: u64 = values.iter().sum();
    Some(CpuTimes {
        busy: total.saturating_sub(idle),
        total,
    })
}

fn memory(meminfo: &str) -> Option<(u64, u64)> {
    let field = |name: &str| {
        meminfo
            .lines()
            .find_map(|line| line.strip_prefix(name))?
            .split_whitespace()
            .next()?
            .parse::<u64>()
            .ok()
            .map(|kibibytes| kibibytes * 1024)
    };
    let total = field("MemTotal:")?;
    let available = field("MemAvailable:")?;
    Some((total.saturating_sub(available), total))
}

async fn read(path: &str) -> Option<String> {
    tokio::fs::read_to_string(path).await.ok()
}

async fn cpu_usage() -> Option<f64> {
    let before = cpu_times(&read("/proc/stat").await?)?;
    tokio::time::sleep(CPU_SAMPLE).await;
    let after = cpu_times(&read("/proc/stat").await?)?;
    let total = after
        .total
        .checked_sub(before.total)
        .filter(|total| *total > 0)?;
    Some(after.busy.saturating_sub(before.busy) as f64 / total as f64)
}

pub(super) async fn sample() -> ServerLoad {
    let (cpu, meminfo, loadavg) =
        tokio::join!(cpu_usage(), read("/proc/meminfo"), read("/proc/loadavg"));
    let memory = meminfo.as_deref().and_then(memory);
    ServerLoad {
        cpu,
        cores: std::thread::available_parallelism().map_or(1, |cores| cores.get() as u32),
        load: loadavg
            .as_deref()
            .and_then(|value| value.split_whitespace().next()?.parse().ok()),
        memory_used: memory.map(|(used, _)| used),
        memory_total: memory.map(|(_, total)| total),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cpu_and_memory_are_read_from_proc_files() {
        let times = cpu_times("cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 2 3 4\n").unwrap();
        assert_eq!((times.busy, times.total), (150, 1000));
        assert!(cpu_times("intr 1 2 3").is_none());
        assert_eq!(
            memory("MemTotal:       8000 kB\nMemFree: 100 kB\nMemAvailable:   2000 kB\n"),
            Some((6000 * 1024, 8000 * 1024))
        );
    }
}
