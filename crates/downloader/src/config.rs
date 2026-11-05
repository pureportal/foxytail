use anyhow::{Result, ensure};
use serde::{Deserialize, Serialize};
use std::{net::SocketAddr, path::PathBuf};

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub listen: SocketAddr,
    pub data_directory: PathBuf,
    pub api_key: String,
    pub submission_key: String,
    pub server: NewsServer,
    pub indexer_hosts: Vec<String>,
    pub max_file_bytes: u64,
    pub max_unpacked_bytes: u64,
    pub archive_tool: String,
    pub par2_tool: String,
    pub vpn_health: Option<SocketAddr>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct NewsServer {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub connections: usize,
    pub tls: bool,
}

impl Config {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            self.data_directory.is_absolute(),
            "Download directory must be absolute"
        );
        ensure!(
            self.vpn_health
                .is_none_or(|address| address.ip().is_loopback() && address.port() > 0),
            "VPN health endpoint must be local to the downloader network namespace"
        );
        ensure!(
            self.api_key.len() >= 32
                && self.submission_key.len() >= 32
                && self.api_key != self.submission_key,
            "Use distinct API and submission keys of at least 32 characters"
        );
        ensure!(
            (1..=32).contains(&self.server.connections),
            "Use 1 to 32 connections"
        );
        ensure!(
            self.server.port > 0 && self.max_file_bytes > 0 && self.max_unpacked_bytes > 0,
            "Invalid download limits"
        );
        ensure!(
            !self.archive_tool.is_empty() && !self.par2_tool.is_empty(),
            "Post-processing tools must be configured"
        );
        for value in [
            &self.server.host,
            &self.server.username,
            &self.server.password,
        ] {
            ensure!(
                !value.is_empty() && !value.chars().any(char::is_control),
                "Invalid news server setting"
            );
        }
        if !self.server.tls {
            ensure!(
                self.server
                    .host
                    .parse::<std::net::IpAddr>()
                    .is_ok_and(|ip| ip.is_loopback()),
                "Unencrypted NNTP is only allowed on loopback for protocol tests"
            );
        }
        Ok(())
    }
}
