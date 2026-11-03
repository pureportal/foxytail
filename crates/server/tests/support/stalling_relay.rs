use std::net::SocketAddr;
use tokio::{
    net::{TcpListener, TcpStream},
    sync::watch,
    task::{JoinHandle, JoinSet},
};

pub(crate) struct StallingRelay {
    pub address: SocketAddr,
    paused: watch::Sender<bool>,
    task: JoinHandle<()>,
}

impl StallingRelay {
    pub async fn start(host: String, port: u16) -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let (paused, gate) = watch::channel(false);
        let task = tokio::spawn(async move {
            let mut connections = JoinSet::new();
            loop {
                tokio::select! {
                    accepted = listener.accept() => {
                        let (mut incoming, _) = accepted.unwrap();
                        let host = host.clone();
                        let mut gate = gate.clone();
                        connections.spawn(async move {
                            let mut upstream = TcpStream::connect((host.as_str(), port)).await.unwrap();
                            let forwarding = tokio::io::copy_bidirectional(&mut incoming, &mut upstream);
                            tokio::pin!(forwarding);
                            loop {
                                tokio::select! {
                                    biased;
                                    changed = gate.changed() => {
                                        if changed.is_err() { break; }
                                    }
                                    result = &mut forwarding, if !*gate.borrow() => {
                                        result.unwrap();
                                        break;
                                    }
                                }
                            }
                        });
                    }
                    completed = connections.join_next(), if !connections.is_empty() => {
                        completed.unwrap().unwrap();
                    }
                }
            }
        });
        Self {
            address,
            paused,
            task,
        }
    }

    pub fn pause(&self, value: bool) {
        self.paused.send(value).unwrap();
    }
}

impl Drop for StallingRelay {
    fn drop(&mut self) {
        self.task.abort();
    }
}
