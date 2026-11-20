use anyhow::{Result, ensure};
use std::path::PathBuf;

#[derive(Clone)]
pub struct Config {
    pub data_directory: PathBuf,
    pub archive_key: String,
    pub server: NewsServer,
    pub network: crate::network::Network,
    pub max_file_bytes: u64,
    pub max_unpacked_bytes: u64,
    pub archive_tool: String,
    pub par2_tool: String,
    pub keep_free: u64,
    pub disk_space: fn(&std::path::Path) -> Result<crate::space::DiskSpace>,
}

#[derive(Clone)]
pub struct NewsServer {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub connections: usize,
    pub tls: bool,
}

impl NewsServer {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            (1..=32).contains(&self.connections),
            "Use 1 to 32 connections"
        );
        ensure!(self.port > 0, "Invalid news server port");
        for value in [&self.host, &self.username, &self.password] {
            ensure!(
                !value.is_empty() && !value.chars().any(char::is_control),
                "Invalid news server setting"
            );
        }
        if !self.tls {
            ensure!(
                self.host
                    .parse::<std::net::IpAddr>()
                    .is_ok_and(|ip| ip.is_loopback()),
                "Unencrypted NNTP is only allowed on loopback for protocol tests"
            );
        }
        Ok(())
    }
}

impl Config {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            self.data_directory.is_absolute(),
            "Download directory must be absolute"
        );
        ensure!(
            self.archive_key.len() >= 32,
            "Use an archive key of at least 32 characters"
        );
        ensure!(
            self.max_file_bytes > 0 && self.max_unpacked_bytes > 0,
            "Invalid download limits"
        );
        ensure!(
            !self.archive_tool.is_empty() && !self.par2_tool.is_empty(),
            "Post-processing tools must be configured"
        );
        self.server.validate()
    }
}
