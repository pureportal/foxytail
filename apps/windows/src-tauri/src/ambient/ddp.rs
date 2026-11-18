use std::{
    net::{SocketAddr, ToSocketAddrs, UdpSocket},
    time::{Duration, Instant},
};

const PORT: u16 = 4048;
const HEADER: usize = 10;
const MAX_DATA: usize = 1440;
const RETRY: Duration = Duration::from_secs(5);

pub struct DdpOutput {
    host: String,
    address: Option<SocketAddr>,
    retry_at: Instant,
    sequence: u8,
}

impl DdpOutput {
    pub fn new(host: String) -> Self {
        Self {
            host,
            address: None,
            retry_at: Instant::now(),
            sequence: 0,
        }
    }

    pub fn send(&mut self, socket: &UdpSocket, colors: &[u8], rgbw: bool) {
        let Some(target) = self.resolve() else {
            return;
        };
        self.sequence = self.sequence % 15 + 1;
        let mut packet = [0u8; HEADER + MAX_DATA];
        for (index, chunk) in colors.chunks(MAX_DATA).enumerate() {
            let offset = index * MAX_DATA;
            let last = offset + chunk.len() >= colors.len();
            packet[0] = if last { 0x41 } else { 0x40 };
            packet[1] = self.sequence;
            packet[2] = if rgbw { 0x1B } else { 0x0B };
            packet[3] = 1;
            packet[4..8].copy_from_slice(&(offset as u32).to_be_bytes());
            packet[8..10].copy_from_slice(&(chunk.len() as u16).to_be_bytes());
            packet[HEADER..HEADER + chunk.len()].copy_from_slice(chunk);
            if socket
                .send_to(&packet[..HEADER + chunk.len()], target)
                .is_err()
            {
                self.address = None;
                self.retry_at = Instant::now() + RETRY;
                return;
            }
        }
    }

    fn resolve(&mut self) -> Option<SocketAddr> {
        if self.address.is_none() && Instant::now() >= self.retry_at {
            self.address = (self.host.as_str(), PORT)
                .to_socket_addrs()
                .ok()
                .and_then(|mut addresses| addresses.find(SocketAddr::is_ipv4));
            if self.address.is_none() {
                self.retry_at = Instant::now() + RETRY;
            }
        }
        self.address
    }
}
