use mdns_sd::{ServiceDaemon, ServiceEvent};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    time::{Duration, Instant},
};
use tokio::net::TcpStream;

const SERVICE: &str = "_wled._tcp.local.";
const SEARCH: Duration = Duration::from_secs(4);
const TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Serialize)]
pub struct Device {
    name: String,
    host: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    name: String,
    led_count: u32,
    rgbw: bool,
    matrix: Option<Matrix>,
}

#[derive(Serialize)]
pub struct Matrix {
    width: u32,
    height: u32,
}

#[derive(Deserialize)]
struct WledMatrix {
    w: u32,
    h: u32,
}

#[derive(Deserialize)]
struct WledLeds {
    count: u32,
    rgbw: Option<bool>,
    lc: Option<u32>,
    matrix: Option<WledMatrix>,
    fps: Option<u32>,
}

#[derive(Deserialize)]
struct WledWifi {
    signal: Option<u32>,
}

#[derive(Deserialize)]
struct WledInfo {
    #[serde(default)]
    name: String,
    leds: WledLeds,
    wifi: Option<WledWifi>,
    #[serde(default)]
    live: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reach {
    round_trip_ms: f32,
    refresh_rate: Option<u32>,
    signal: Option<u32>,
    receiving: bool,
}

pub fn discover() -> Result<Vec<Device>, String> {
    let daemon = ServiceDaemon::new().map_err(|_| "Local discovery is unavailable.")?;
    let receiver = daemon
        .browse(SERVICE)
        .map_err(|_| "Local discovery is unavailable.")?;
    let deadline = Instant::now() + SEARCH;
    let suffix = format!(".{SERVICE}");
    let mut found = BTreeMap::new();
    while let Some(remaining) = deadline.checked_duration_since(Instant::now()) {
        match receiver.recv_timeout(remaining) {
            Ok(ServiceEvent::ServiceResolved(service)) => {
                if let Some(address) = service.get_addresses_v4().into_iter().min() {
                    let name = service
                        .fullname
                        .strip_suffix(&suffix)
                        .unwrap_or(&service.fullname)
                        .to_owned();
                    found.insert(address.to_string(), name);
                }
            }
            Ok(_) => {}
            Err(_) => break,
        }
    }
    if daemon.shutdown().is_err() {
        eprintln!("Local discovery cleanup failed");
    }
    Ok(found
        .into_iter()
        .map(|(host, name)| Device { name, host })
        .collect())
}

async fn information(host: &str) -> Result<WledInfo, String> {
    let unreachable = || format!("{host} could not be reached.");
    let rejected = || format!("{host} is not a WLED controller.");
    let body = reqwest::Client::new()
        .get(format!("http://{host}/json/info"))
        .timeout(TIMEOUT)
        .send()
        .await
        .map_err(|_| unreachable())?
        .error_for_status()
        .map_err(|_| rejected())?
        .bytes()
        .await
        .map_err(|_| unreachable())?;
    serde_json::from_slice(&body).map_err(|_| rejected())
}

pub async fn reach(host: &str) -> Result<Reach, String> {
    let started = Instant::now();
    let connected = tokio::time::timeout(TIMEOUT, TcpStream::connect((host, 80))).await;
    let round_trip = started.elapsed();
    if !matches!(connected, Ok(Ok(_))) {
        return Err(format!("{host} could not be reached."));
    }
    drop(connected);
    let info = information(host).await?;
    Ok(Reach {
        round_trip_ms: round_trip.as_secs_f32() * 1000.,
        refresh_rate: info.leds.fps,
        signal: info.wifi.and_then(|wifi| wifi.signal),
        receiving: info.live,
    })
}

pub async fn inspect(host: &str) -> Result<Info, String> {
    let info = information(host).await?;
    Ok(Info {
        name: if info.name.is_empty() {
            host.to_owned()
        } else {
            info.name
        },
        led_count: info.leds.count,
        rgbw: info.leds.rgbw.unwrap_or_else(|| {
            info.leds
                .lc
                .is_some_and(|capabilities| capabilities & 2 != 0)
        }),
        matrix: info
            .leds
            .matrix
            .filter(|matrix| matrix.w > 1 && matrix.h > 1)
            .map(|matrix| Matrix {
                width: matrix.w,
                height: matrix.h,
            }),
    })
}
