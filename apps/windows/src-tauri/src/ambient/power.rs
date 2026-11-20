use std::{
    io::{self, Read, Write},
    net::{SocketAddr, TcpStream, ToSocketAddrs},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc::{Sender, channel},
    },
    thread,
    time::{Duration, Instant},
};

const TIMEOUT: Duration = Duration::from_secs(3);
const RETRY: Duration = Duration::from_secs(5);

enum Request {
    Hold,
    Release,
}

pub struct WledPower {
    holding: bool,
    retry_at: Instant,
    failed: Arc<AtomicBool>,
    requests: Sender<Request>,
}

impl WledPower {
    pub fn new(host: String) -> Self {
        let (requests, received) = channel();
        let failed = Arc::new(AtomicBool::new(false));
        let failure = failed.clone();
        thread::Builder::new()
            .name("ambient-power".into())
            .spawn(move || {
                let mut switched_on = false;
                for request in received {
                    match request {
                        Request::Hold => match powered(&host) {
                            Ok(true) => {}
                            Ok(false) if switch(&host, true).is_ok() => switched_on = true,
                            _ => failure.store(true, Ordering::Relaxed),
                        },
                        Request::Release if switched_on => {
                            switched_on = false;
                            if switch(&host, false).is_err() {
                                eprintln!("Ambient light could not switch {host} off");
                            }
                        }
                        Request::Release => {}
                    }
                }
            })
            .expect("Ambient light power thread could not start");
        Self {
            holding: false,
            retry_at: Instant::now(),
            failed,
            requests,
        }
    }

    pub fn hold(&mut self) {
        if self.failed.swap(false, Ordering::Relaxed) {
            self.holding = false;
            self.retry_at = Instant::now() + RETRY;
        }
        if self.holding || Instant::now() < self.retry_at {
            return;
        }
        self.holding = self.requests.send(Request::Hold).is_ok();
    }

    pub fn release(&mut self) {
        if std::mem::take(&mut self.holding) && self.requests.send(Request::Release).is_err() {
            eprintln!("Ambient light power thread stopped");
        }
    }
}

impl Drop for WledPower {
    fn drop(&mut self) {
        self.release();
    }
}

fn powered(host: &str) -> io::Result<bool> {
    let state: serde_json::Value = serde_json::from_str(&request(host, "GET", None)?)?;
    Ok(state["on"].as_bool().unwrap_or(false))
}

fn switch(host: &str, on: bool) -> io::Result<()> {
    request(host, "POST", Some(&format!("{{\"on\":{on}}}"))).map(drop)
}

fn request(host: &str, method: &str, body: Option<&str>) -> io::Result<String> {
    let address = (host, 80)
        .to_socket_addrs()?
        .find(SocketAddr::is_ipv4)
        .ok_or(io::ErrorKind::NotFound)?;
    let mut stream = TcpStream::connect_timeout(&address, TIMEOUT)?;
    stream.set_read_timeout(Some(TIMEOUT))?;
    stream.set_write_timeout(Some(TIMEOUT))?;
    let payload = body.unwrap_or_default();
    let content = if body.is_some() {
        format!(
            "Content-Type: application/json\r\nContent-Length: {}\r\n",
            payload.len()
        )
    } else {
        String::new()
    };
    write!(
        stream,
        "{method} /json/state HTTP/1.0\r\nHost: {host}\r\nConnection: close\r\n{content}\r\n{payload}"
    )?;
    let mut response = Vec::new();
    let mut chunk = [0u8; 2048];
    while !complete(&response) {
        let read = stream.read(&mut chunk)?;
        if read == 0 {
            break;
        }
        response.extend_from_slice(&chunk[..read]);
    }
    let response = String::from_utf8(response).map_err(|_| io::ErrorKind::InvalidData)?;
    let (head, body) = response
        .split_once("\r\n\r\n")
        .ok_or(io::ErrorKind::InvalidData)?;
    if head.split(' ').nth(1) != Some("200") {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(body.to_owned())
}

fn complete(response: &[u8]) -> bool {
    let Some(end) = response.windows(4).position(|window| window == b"\r\n\r\n") else {
        return false;
    };
    String::from_utf8_lossy(&response[..end])
        .lines()
        .find_map(|line| {
            let (name, value) = line.split_once(':')?;
            name.eq_ignore_ascii_case("content-length")
                .then(|| value.trim().parse::<usize>().ok())?
        })
        .is_some_and(|length| response.len() >= end + 4 + length)
}
