use crate::wireguard::WireGuard;
use anyhow::{Context, Result};
use boringtun::{
    noise::{Tunn, TunnResult},
    x25519::{PublicKey, StaticSecret},
};
use smoltcp::{
    iface::{Config as InterfaceConfig, Interface, SocketHandle, SocketSet},
    phy::{Device, DeviceCapabilities, Medium, RxToken, TxToken},
    socket::{tcp, udp},
    time::Instant,
    wire::{HardwareAddress, IpAddress, IpCidr, IpEndpoint},
};
use std::{
    collections::{HashMap, VecDeque},
    net::{Ipv4Addr, SocketAddr, SocketAddrV4},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt, DuplexStream},
    net::UdpSocket,
    sync::{Notify, mpsc, oneshot},
    task::JoinHandle,
};

const MTU: usize = 1420;
const PACKET_BUFFER: usize = MTU + 256;
const TCP_BUFFER: usize = 512 * 1024;
const CHUNK: usize = 16 * 1024;
const FRESH_HANDSHAKE: Duration = Duration::from_secs(180);
const DNS_TIMEOUT: Duration = Duration::from_secs(5);
const LONGEST_WAIT: Duration = Duration::from_millis(250);
const UDP_BUFFER: usize = 8 * 1024 * 1024;
const RECEIVE_BATCH: usize = 256;
const TCP_TIMEOUT: smoltcp::time::Duration = smoltcp::time::Duration::from_secs(60);
const TCP_KEEP_ALIVE: smoltcp::time::Duration = smoltcp::time::Duration::from_secs(20);

fn udp_socket(address: SocketAddr) -> Result<UdpSocket> {
    let socket = socket2::Socket::new(
        socket2::Domain::for_address(address),
        socket2::Type::DGRAM,
        Some(socket2::Protocol::UDP),
    )?;
    let _ = socket.set_recv_buffer_size(UDP_BUFFER);
    let _ = socket.set_send_buffer_size(UDP_BUFFER);
    socket.set_nonblocking(true)?;
    socket.bind(&address.into())?;
    Ok(UdpSocket::from_std(socket.into())?)
}

type Reply = oneshot::Sender<Result<DuplexStream>>;

enum Command {
    Connect {
        remote: SocketAddrV4,
        reply: Reply,
    },
    Resolve {
        host: String,
        reply: oneshot::Sender<Result<Ipv4Addr>>,
    },
    #[cfg(test)]
    Listen {
        port: u16,
        reply: Reply,
    },
}

pub struct Tunnel {
    commands: mpsc::Sender<Command>,
    connected: Arc<AtomicBool>,
    driver: JoinHandle<()>,
}

impl Drop for Tunnel {
    fn drop(&mut self) {
        self.driver.abort();
    }
}

impl Tunnel {
    pub async fn start(config: WireGuard) -> Result<Self> {
        let endpoint = tokio::net::lookup_host(config.endpoint.as_str())
            .await
            .context("The VPN server could not be found")?
            .find(SocketAddr::is_ipv4)
            .context("The VPN server has no IPv4 address")?;
        let socket = udp_socket(SocketAddr::from(([0, 0, 0, 0], 0)))?;
        Ok(Self::spawn(config, socket, Some(endpoint)))
    }

    fn spawn(config: WireGuard, socket: UdpSocket, endpoint: Option<SocketAddr>) -> Self {
        let (commands, receiver) = mpsc::channel(64);
        let connected = Arc::new(AtomicBool::new(false));
        let driver =
            tokio::spawn(Driver::new(config, socket, endpoint, connected.clone()).run(receiver));
        Self {
            commands,
            connected,
            driver,
        }
    }

    pub fn connected(&self) -> bool {
        self.connected.load(Ordering::Acquire)
    }

    pub async fn wait_until_connected(&self, limit: Duration) -> bool {
        let deadline = tokio::time::Instant::now() + limit;
        while !self.connected() {
            if tokio::time::Instant::now() >= deadline {
                return false;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        true
    }

    pub async fn connect(&self, host: &str, port: u16) -> Result<DuplexStream> {
        let address = match host.parse::<Ipv4Addr>() {
            Ok(address) => address,
            Err(_) => {
                let (reply, answer) = oneshot::channel();
                self.send(Command::Resolve {
                    host: host.to_owned(),
                    reply,
                })
                .await?;
                answer.await.context("The VPN connection stopped")??
            }
        };
        let (reply, answer) = oneshot::channel();
        self.send(Command::Connect {
            remote: SocketAddrV4::new(address, port),
            reply,
        })
        .await?;
        answer.await.context("The VPN connection stopped")?
    }

    async fn send(&self, command: Command) -> Result<()> {
        self.commands
            .send(command)
            .await
            .map_err(|_| anyhow::anyhow!("The VPN connection stopped"))
    }
}

#[derive(Default)]
struct VirtualDevice {
    inbound: VecDeque<Vec<u8>>,
    outbound: VecDeque<Vec<u8>>,
}

struct Packet(Vec<u8>);
struct Outbox<'a>(&'a mut VecDeque<Vec<u8>>);

impl RxToken for Packet {
    fn consume<R, F: FnOnce(&[u8]) -> R>(self, f: F) -> R {
        f(&self.0)
    }
}

impl TxToken for Outbox<'_> {
    fn consume<R, F: FnOnce(&mut [u8]) -> R>(self, len: usize, f: F) -> R {
        let mut packet = vec![0; len];
        let result = f(&mut packet);
        self.0.push_back(packet);
        result
    }
}

impl Device for VirtualDevice {
    type RxToken<'a> = Packet;
    type TxToken<'a> = Outbox<'a>;

    fn receive(&mut self, _: Instant) -> Option<(Self::RxToken<'_>, Self::TxToken<'_>)> {
        let packet = self.inbound.pop_front()?;
        Some((Packet(packet), Outbox(&mut self.outbound)))
    }

    fn transmit(&mut self, _: Instant) -> Option<Self::TxToken<'_>> {
        Some(Outbox(&mut self.outbound))
    }

    fn capabilities(&self) -> DeviceCapabilities {
        let mut capabilities = DeviceCapabilities::default();
        capabilities.medium = Medium::Ip;
        capabilities.max_transmission_unit = MTU;
        capabilities
    }
}

struct Link {
    handle: SocketHandle,
    reply: Option<Reply>,
    application: Option<DuplexStream>,
    outgoing: mpsc::Receiver<Vec<u8>>,
    unsent: Vec<u8>,
    incoming: Option<mpsc::Sender<Vec<u8>>>,
    closing: bool,
}

struct Lookup {
    reply: oneshot::Sender<Result<Ipv4Addr>>,
    deadline: tokio::time::Instant,
}

struct Driver {
    tunnel: Tunn,
    socket: UdpSocket,
    endpoint: Option<SocketAddr>,
    connected: Arc<AtomicBool>,
    device: VirtualDevice,
    interface: Interface,
    sockets: SocketSet<'static>,
    links: Vec<Link>,
    dns: Vec<Ipv4Addr>,
    dns_socket: SocketHandle,
    lookups: HashMap<u16, Lookup>,
    wake: Arc<Notify>,
    next_port: u16,
    next_query: u16,
    buffer: Vec<u8>,
    datagrams: Vec<Vec<u8>>,
}

fn pump(
    stream: DuplexStream,
    outgoing: mpsc::Sender<Vec<u8>>,
    mut incoming: mpsc::Receiver<Vec<u8>>,
    wake: Arc<Notify>,
) {
    let (mut reader, mut writer) = tokio::io::split(stream);
    let upload_wake = wake.clone();
    tokio::spawn(async move {
        let mut chunk = vec![0; CHUNK];
        while let Ok(count) = reader.read(&mut chunk).await {
            if count == 0 || outgoing.send(chunk[..count].to_vec()).await.is_err() {
                break;
            }
            upload_wake.notify_one();
        }
        drop(outgoing);
        upload_wake.notify_one();
    });
    tokio::spawn(async move {
        while let Some(data) = incoming.recv().await {
            if writer.write_all(&data).await.is_err() {
                break;
            }
            wake.notify_one();
        }
        let _ = writer.shutdown().await;
    });
}

impl Driver {
    fn new(
        config: WireGuard,
        socket: UdpSocket,
        endpoint: Option<SocketAddr>,
        connected: Arc<AtomicBool>,
    ) -> Self {
        let index = (uuid::Uuid::new_v4().as_u128() & 0x00FF_FFFF) as u32;
        let tunnel = Tunn::new(
            StaticSecret::from(config.private_key),
            PublicKey::from(config.peer_public_key),
            config.preshared_key,
            Some(25),
            index,
            None,
        );
        let mut device = VirtualDevice::default();
        let mut interface = Interface::new(
            InterfaceConfig::new(HardwareAddress::Ip),
            &mut device,
            Instant::now(),
        );
        interface.update_ip_addrs(|addresses| {
            let _ = addresses.push(IpCidr::new(IpAddress::Ipv4(config.address), 32));
        });
        let _ = interface
            .routes_mut()
            .add_default_ipv4_route(config.address);
        let mut sockets = SocketSet::new(Vec::new());
        let dns_socket = sockets.add(udp::Socket::new(
            udp::PacketBuffer::new(vec![udp::PacketMetadata::EMPTY; 16], vec![0; 8192]),
            udp::PacketBuffer::new(vec![udp::PacketMetadata::EMPTY; 16], vec![0; 8192]),
        ));
        let _ = sockets
            .get_mut::<udp::Socket>(dns_socket)
            .bind(IpEndpoint::new(IpAddress::Ipv4(config.address), 39_999));
        Self {
            tunnel,
            socket,
            endpoint,
            connected,
            device,
            interface,
            sockets,
            links: Vec::new(),
            dns: config.dns,
            dns_socket,
            lookups: HashMap::new(),
            wake: Arc::new(Notify::new()),
            next_port: 40_000,
            next_query: (index & 0xFFFF) as u16,
            buffer: vec![0; PACKET_BUFFER],
            datagrams: Vec::new(),
        }
    }

    async fn run(mut self, mut commands: mpsc::Receiver<Command>) {
        let mut timers = tokio::time::interval(Duration::from_millis(250));
        timers.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut datagram = vec![0; 65_536];
        let wake = self.wake.clone();
        if self.endpoint.is_some() {
            self.handshake();
        }
        loop {
            self.drive();
            self.send().await;
            let delay = self
                .interface
                .poll_delay(Instant::now(), &self.sockets)
                .map(|delay| Duration::from_micros(delay.total_micros()))
                .unwrap_or(LONGEST_WAIT)
                .min(LONGEST_WAIT);
            tokio::select! {
                received = self.socket.recv_from(&mut datagram) => {
                    if let Ok((count, source)) = received {
                        self.receive(&datagram[..count], source);
                        for _ in 1..RECEIVE_BATCH {
                            let Ok((count, source)) = self.socket.try_recv_from(&mut datagram) else {
                                break;
                            };
                            self.receive(&datagram[..count], source);
                        }
                    }
                }
                command = commands.recv() => match command {
                    Some(command) => self.command(command),
                    None => return,
                },
                _ = wake.notified() => {}
                _ = timers.tick() => self.timers(),
                _ = tokio::time::sleep(delay) => {}
            }
        }
    }

    fn transmit(&mut self, packet: &[u8]) {
        self.datagrams.push(packet.to_vec());
    }

    async fn send(&mut self) {
        let Some(endpoint) = self.endpoint else {
            self.datagrams.clear();
            return;
        };
        for datagram in std::mem::take(&mut self.datagrams) {
            let _ = self.socket.send_to(&datagram, endpoint).await;
        }
    }

    fn receive(&mut self, datagram: &[u8], source: SocketAddr) {
        self.endpoint.get_or_insert(source);
        let mut buffer = std::mem::take(&mut self.buffer);
        let mut result = self.tunnel.decapsulate(None, datagram, &mut buffer);
        loop {
            match result {
                TunnResult::WriteToNetwork(packet) => {
                    let packet = packet.to_vec();
                    self.transmit(&packet);
                    result = self.tunnel.decapsulate(None, &[], &mut buffer);
                }
                TunnResult::WriteToTunnelV4(packet, _) | TunnResult::WriteToTunnelV6(packet, _) => {
                    self.device.inbound.push_back(packet.to_vec());
                    break;
                }
                _ => break,
            }
        }
        self.buffer = buffer;
    }

    fn handshake(&mut self) {
        let mut buffer = std::mem::take(&mut self.buffer);
        if let TunnResult::WriteToNetwork(packet) =
            self.tunnel.format_handshake_initiation(&mut buffer, false)
        {
            let packet = packet.to_vec();
            self.transmit(&packet);
        }
        self.buffer = buffer;
    }

    fn timers(&mut self) {
        let mut buffer = std::mem::take(&mut self.buffer);
        if let TunnResult::WriteToNetwork(packet) = self.tunnel.update_timers(&mut buffer) {
            let packet = packet.to_vec();
            self.transmit(&packet);
        }
        self.buffer = buffer;
        let now = tokio::time::Instant::now();
        let expired: Vec<u16> = self
            .lookups
            .iter()
            .filter(|(_, lookup)| lookup.deadline <= now)
            .map(|(id, _)| *id)
            .collect();
        for id in expired {
            if let Some(lookup) = self.lookups.remove(&id) {
                let _ = lookup
                    .reply
                    .send(Err(anyhow::anyhow!("The host name lookup timed out")));
            }
        }
    }

    fn tcp_socket() -> tcp::Socket<'static> {
        let mut socket = tcp::Socket::new(
            tcp::SocketBuffer::new(vec![0; TCP_BUFFER]),
            tcp::SocketBuffer::new(vec![0; TCP_BUFFER]),
        );
        socket.set_congestion_control(tcp::CongestionControl::Cubic);
        socket.set_nagle_enabled(false);
        socket.set_timeout(Some(TCP_TIMEOUT));
        socket.set_keep_alive(Some(TCP_KEEP_ALIVE));
        socket
    }

    fn link(&mut self, handle: SocketHandle, reply: Reply) {
        let (application, network) = tokio::io::duplex(TCP_BUFFER);
        let (outgoing_sender, outgoing) = mpsc::channel(8);
        let (incoming, incoming_receiver) = mpsc::channel(8);
        pump(
            network,
            outgoing_sender,
            incoming_receiver,
            self.wake.clone(),
        );
        self.links.push(Link {
            handle,
            reply: Some(reply),
            application: Some(application),
            outgoing,
            unsent: Vec::new(),
            incoming: Some(incoming),
            closing: false,
        });
    }

    fn command(&mut self, command: Command) {
        match command {
            Command::Connect { remote, reply } => {
                let mut socket = Self::tcp_socket();
                self.next_port = if self.next_port >= 60_000 {
                    40_000
                } else {
                    self.next_port + 1
                };
                let started = socket.connect(
                    self.interface.context(),
                    IpEndpoint::new(IpAddress::Ipv4(*remote.ip()), remote.port()),
                    self.next_port,
                );
                if started.is_err() {
                    let _ = reply.send(Err(anyhow::anyhow!("The connection could not be opened")));
                    return;
                }
                let handle = self.sockets.add(socket);
                self.link(handle, reply);
            }
            Command::Resolve { host, reply } => {
                if self.dns.is_empty() {
                    let _ = reply.send(Err(anyhow::anyhow!("The VPN has no name server")));
                    return;
                }
                self.next_query = self.next_query.wrapping_add(1);
                let id = self.next_query;
                let query = match crate::dns::query(id, &host) {
                    Ok(query) => query,
                    Err(error) => {
                        let _ = reply.send(Err(error));
                        return;
                    }
                };
                let socket = self.sockets.get_mut::<udp::Socket>(self.dns_socket);
                let sent = self
                    .dns
                    .iter()
                    .filter(|server| {
                        socket
                            .send_slice(&query, IpEndpoint::new(IpAddress::Ipv4(**server), 53))
                            .is_ok()
                    })
                    .count();
                if sent == 0 {
                    let _ = reply.send(Err(anyhow::anyhow!("The host name lookup failed")));
                    return;
                }
                self.lookups.insert(
                    id,
                    Lookup {
                        reply,
                        deadline: tokio::time::Instant::now() + DNS_TIMEOUT,
                    },
                );
            }
            #[cfg(test)]
            Command::Listen { port, reply } => {
                let mut socket = Self::tcp_socket();
                if socket.listen(port).is_err() {
                    let _ = reply.send(Err(anyhow::anyhow!("Listen failed")));
                    return;
                }
                let handle = self.sockets.add(socket);
                self.link(handle, reply);
            }
        }
    }

    fn drive(&mut self) {
        for _ in 0..2 {
            self.exchange();
            self.interface
                .poll(Instant::now(), &mut self.device, &mut self.sockets);
            self.flush();
        }
        self.answers();
        let fresh = self
            .tunnel
            .time_since_last_handshake()
            .is_some_and(|age| age < FRESH_HANDSHAKE);
        self.connected.store(fresh, Ordering::Release);
        let sockets = &mut self.sockets;
        self.links.retain(|link| {
            let socket = sockets.get::<tcp::Socket>(link.handle);
            let finished = matches!(socket.state(), tcp::State::Closed | tcp::State::TimeWait)
                && link.reply.is_none()
                && (link.closing || link.incoming.is_none());
            if finished {
                sockets.remove(link.handle);
            }
            !finished
        });
    }

    fn flush(&mut self) {
        let mut buffer = std::mem::take(&mut self.buffer);
        while let Some(packet) = self.device.outbound.pop_front() {
            if let TunnResult::WriteToNetwork(datagram) =
                self.tunnel.encapsulate(&packet, &mut buffer)
            {
                let datagram = datagram.to_vec();
                self.transmit(&datagram);
            }
        }
        self.buffer = buffer;
    }

    fn answers(&mut self) {
        let socket = self.sockets.get_mut::<udp::Socket>(self.dns_socket);
        let mut message = [0u8; 1500];
        while let Ok((count, _)) = socket.recv_slice(&mut message) {
            let response = &message[..count];
            if let Some(lookup) =
                crate::dns::response_id(response).and_then(|id| self.lookups.remove(&id))
            {
                let _ = lookup.reply.send(crate::dns::address(response));
            }
        }
    }

    fn exchange(&mut self) {
        for link in &mut self.links {
            let socket = self.sockets.get_mut::<tcp::Socket>(link.handle);
            if link.reply.as_ref().is_some_and(oneshot::Sender::is_closed) {
                socket.abort();
                link.reply = None;
                link.application = None;
                link.incoming = None;
                link.closing = true;
                continue;
            }
            if link.reply.is_some() {
                match socket.state() {
                    tcp::State::Established => {
                        if let (Some(reply), Some(application)) =
                            (link.reply.take(), link.application.take())
                        {
                            let _ = reply.send(Ok(application));
                        }
                    }
                    tcp::State::Closed if !socket.is_open() => {
                        if let Some(reply) = link.reply.take() {
                            let _ = reply.send(Err(anyhow::anyhow!(
                                "The server could not be reached through the VPN"
                            )));
                        }
                        link.incoming = None;
                        link.closing = true;
                    }
                    _ => {}
                }
                continue;
            }
            while socket.can_send() {
                if link.unsent.is_empty() {
                    match link.outgoing.try_recv() {
                        Ok(data) => link.unsent = data,
                        Err(mpsc::error::TryRecvError::Empty) => break,
                        Err(mpsc::error::TryRecvError::Disconnected) => {
                            if !link.closing {
                                socket.close();
                                link.closing = true;
                            }
                            break;
                        }
                    }
                }
                match socket.send_slice(&link.unsent) {
                    Ok(0) | Err(_) => break,
                    Ok(count) => {
                        link.unsent.drain(..count);
                    }
                }
            }
            if link.incoming.as_ref().is_some_and(mpsc::Sender::is_closed) {
                socket.abort();
                link.incoming = None;
                link.closing = true;
                continue;
            }
            while socket.can_recv() {
                let Some(incoming) = &link.incoming else {
                    break;
                };
                let Ok(permit) = incoming.try_reserve() else {
                    break;
                };
                match socket.recv(|data| {
                    let count = data.len().min(CHUNK);
                    (count, data[..count].to_vec())
                }) {
                    Ok(data) if !data.is_empty() => permit.send(data),
                    _ => break,
                }
            }
            if !socket.may_recv() && !socket.can_recv() {
                link.incoming = None;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use boringtun::x25519::PublicKey;

    fn keys(seed: u8) -> ([u8; 32], [u8; 32]) {
        let secret = StaticSecret::from([seed; 32]);
        (secret.to_bytes(), PublicKey::from(&secret).to_bytes())
    }

    #[tokio::test]
    async fn tcp_streams_travel_through_the_tunnel() {
        let (client_private, client_public) = keys(7);
        let (server_private, server_public) = keys(9);
        let server_socket = udp_socket("127.0.0.1:0".parse().unwrap()).unwrap();
        let server_address = server_socket.local_addr().unwrap();
        let server = Tunnel::spawn(
            WireGuard {
                private_key: server_private,
                address: Ipv4Addr::new(10, 7, 0, 1),
                peer_public_key: client_public,
                preshared_key: None,
                endpoint: String::new(),
                dns: Vec::new(),
            },
            server_socket,
            None,
        );
        let client = Tunnel::spawn(
            WireGuard {
                private_key: client_private,
                address: Ipv4Addr::new(10, 7, 0, 2),
                peer_public_key: server_public,
                preshared_key: None,
                endpoint: server_address.to_string(),
                dns: Vec::new(),
            },
            udp_socket("127.0.0.1:0".parse().unwrap()).unwrap(),
            Some(server_address),
        );
        let (reply, accepted) = oneshot::channel();
        server
            .send(Command::Listen { port: 119, reply })
            .await
            .unwrap();
        let echo = tokio::spawn(async move {
            let mut stream = accepted.await.unwrap().unwrap();
            let mut received = vec![0; 300_000];
            stream.read_exact(&mut received).await.unwrap();
            stream.write_all(&received).await.unwrap();
            stream.shutdown().await.unwrap();
        });
        let mut stream =
            tokio::time::timeout(Duration::from_secs(20), client.connect("10.7.0.1", 119))
                .await
                .unwrap()
                .unwrap();
        let payload: Vec<u8> = (0..300_000u32).map(|value| (value % 251) as u8).collect();
        stream.write_all(&payload).await.unwrap();
        let mut echoed = Vec::new();
        tokio::time::timeout(Duration::from_secs(20), stream.read_to_end(&mut echoed))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(echoed, payload);
        echo.await.unwrap();
        assert!(client.connected());
        let refused =
            tokio::time::timeout(Duration::from_secs(20), client.connect("10.7.0.1", 120))
                .await
                .unwrap();
        assert!(refused.is_err());
    }

    #[tokio::test]
    async fn silent_vpn_servers_never_fall_back_to_direct_connections() {
        let (client_private, _) = keys(7);
        let (_, server_public) = keys(9);
        let silent = udp_socket("127.0.0.1:0".parse().unwrap()).unwrap();
        let silent_address = silent.local_addr().unwrap();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let client = Tunnel::spawn(
            WireGuard {
                private_key: client_private,
                address: Ipv4Addr::new(10, 7, 0, 2),
                peer_public_key: server_public,
                preshared_key: None,
                endpoint: silent_address.to_string(),
                dns: vec![Ipv4Addr::new(10, 7, 0, 1)],
            },
            udp_socket("127.0.0.1:0".parse().unwrap()).unwrap(),
            Some(silent_address),
        );
        assert!(
            !client
                .wait_until_connected(Duration::from_millis(500))
                .await
        );
        let attempt =
            tokio::time::timeout(Duration::from_secs(2), client.connect("127.0.0.1", port)).await;
        assert!(!matches!(attempt, Ok(Ok(_))));
        let lookup =
            tokio::time::timeout(Duration::from_secs(8), client.connect("localhost", port)).await;
        assert!(matches!(lookup, Ok(Err(_))));
        assert!(
            tokio::time::timeout(Duration::from_millis(300), listener.accept())
                .await
                .is_err()
        );
        let mut datagram = [0; 256];
        assert!(silent.try_recv_from(&mut datagram).is_ok());
        assert!(!crate::network::Network::Tunnel(Arc::new(client)).ready());
    }
}
