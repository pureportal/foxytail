use crate::{Candidate, SERVICE_TYPE};
use anyhow::{Context, Result, bail, ensure};
use mdns_sd::{
    DaemonEvent, DaemonStatus, IfKind, Receiver, ServiceDaemon, ServiceEvent, ServiceInfo,
};
use std::{
    collections::BTreeMap,
    net::IpAddr,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

struct Session(Option<ServiceDaemon>);

impl Session {
    fn new(address: Option<IpAddr>) -> Result<Self> {
        if let Some(address) = address {
            ensure!(
                !address.is_unspecified() && !address.is_multicast(),
                "Select a unicast interface address"
            );
            ensure!(
                if_addrs::get_if_addrs()?
                    .iter()
                    .any(|interface| interface.ip() == address),
                "The discovery interface address is unavailable"
            );
        }
        let session = Self(Some(
            ServiceDaemon::new().context("Could not start local discovery")?,
        ));
        let daemon = session.0.as_ref().unwrap();
        if let Some(address) = address {
            daemon.disable_interface(IfKind::All)?;
            daemon.enable_interface(IfKind::Addr(address))?;
        }
        Ok(session)
    }

    fn finish<T>(mut self, result: Result<T>) -> Result<T> {
        let daemon = self.0.take().unwrap();
        let stopped = daemon
            .shutdown()
            .context("Could not stop local discovery")
            .and_then(|receiver| {
                ensure!(
                    matches!(
                        receiver.recv_timeout(Duration::from_secs(2))?,
                        DaemonStatus::Shutdown
                    ),
                    "Local discovery did not stop"
                );
                Ok(())
            });
        match (result, stopped) {
            (Ok(value), Ok(())) => Ok(value),
            (Err(error), Ok(())) | (Ok(_), Err(error)) => Err(error),
            (Err(error), Err(cleanup)) => {
                Err(error.context(format!("Local discovery cleanup also failed: {cleanup}")))
            }
        }
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        if let Some(daemon) = self.0.take()
            && let Err(error) = daemon.shutdown()
        {
            eprintln!("Local discovery cleanup failed: {error}");
        }
    }
}

pub struct Advertisement {
    session: Session,
    fullname: String,
    pub events: Receiver<DaemonEvent>,
}

impl Advertisement {
    pub fn new(candidate: &Candidate, address: IpAddr) -> Result<Self> {
        let session = Session::new(Some(address))?;
        let daemon = session.0.as_ref().unwrap();
        let identity = candidate.server_id.to_string();
        let instance = format!("Foxytail-{}", &identity[..8]);
        let hostname = format!("foxytail-{identity}.local.");
        let port = url::Url::parse(&candidate.origin)?
            .port_or_known_default()
            .unwrap();
        let properties = [
            ("api", "1"),
            ("id", identity.as_str()),
            ("url", candidate.origin.as_str()),
            ("name", candidate.name.as_str()),
        ];
        let service = ServiceInfo::new(
            SERVICE_TYPE,
            &instance,
            &hostname,
            address,
            port,
            &properties[..],
        )?;
        let fullname = service.get_fullname().to_owned();
        let events = daemon.monitor()?;
        daemon.register(service)?;
        Ok(Self {
            session,
            fullname,
            events,
        })
    }

    pub fn close(self) -> Result<()> {
        let outcome = self
            .session
            .0
            .as_ref()
            .unwrap()
            .unregister(&self.fullname)
            .map_err(anyhow::Error::from)
            .and_then(|receiver| {
                receiver
                    .recv_timeout(Duration::from_secs(2))
                    .map(|_| ())
                    .map_err(Into::into)
            });
        self.session.finish(outcome)
    }
}

pub fn browse(
    duration: Duration,
    address: Option<IpAddr>,
    cancelled: &AtomicBool,
) -> Result<Vec<Candidate>> {
    ensure!(
        !duration.is_zero() && duration <= Duration::from_secs(15),
        "Invalid discovery duration"
    );
    let session = Session::new(address)?;
    let daemon = session.0.as_ref().unwrap();
    let result = (|| {
        let receiver = daemon.browse(SERVICE_TYPE)?;
        let monitor = daemon.monitor()?;
        let deadline = Instant::now() + duration;
        let mut found = BTreeMap::new();
        let mut received = 0;
        while Instant::now() < deadline && received < 512 && !cancelled.load(Ordering::Acquire) {
            for _ in 0..64 {
                let Ok(event) = monitor.try_recv() else {
                    break;
                };
                if let DaemonEvent::Error(error) = event {
                    bail!("Local discovery failed: {error}");
                }
            }
            match receiver.recv_timeout(
                deadline
                    .saturating_duration_since(Instant::now())
                    .min(Duration::from_millis(200)),
            ) {
                Ok(ServiceEvent::ServiceResolved(service)) => {
                    received += 1;
                    if let Ok(candidate) = Candidate::from_service(&service)
                        && (found.contains_key(&service.fullname) || found.len() < 32)
                    {
                        found.insert(service.fullname, candidate);
                    }
                }
                Ok(ServiceEvent::ServiceRemoved(_, fullname)) => {
                    received += 1;
                    found.remove(&fullname);
                }
                Ok(_) => {
                    received += 1;
                }
                Err(mdns_sd::RecvTimeoutError::Timeout) => {}
                Err(error) => return Err(error.into()),
            }
        }
        daemon.stop_browse(SERVICE_TYPE)?;
        let mut candidates: Vec<_> = found.into_values().collect();
        candidates.sort_by(|left, right| {
            left.origin
                .cmp(&right.origin)
                .then(left.server_id.cmp(&right.server_id))
        });
        candidates.dedup_by(|left, right| {
            left.origin == right.origin && left.server_id == right.server_id
        });
        Ok(candidates)
    })();
    session.finish(result)
}
