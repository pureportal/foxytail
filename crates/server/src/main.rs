#![deny(clippy::large_futures)]

use clap::{Parser, Subcommand};
use media_server::config::Config;

#[derive(Parser)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}
#[derive(Subcommand)]
enum Command {
    Announce {
        #[arg(long, env = "MEDIA_PUBLIC_BASE_URL")]
        origin: String,
        #[arg(long)]
        address: std::net::IpAddr,
        #[arg(long)]
        ca: Option<std::path::PathBuf>,
    },
    Init {
        #[arg(long, env = "MEDIA_SECRETS_DIR", default_value = "/secrets")]
        directory: std::path::PathBuf,
    },
    Serve,
    Worker,
    Migrate,
    Healthcheck,
    Openapi {
        output: std::path::PathBuf,
    },
    #[command(subcommand)]
    Admin(Admin),
}
#[derive(Subcommand)]
enum Admin {
    Diagnose,
    RecoveryLink {
        email: String,
        #[arg(long)]
        account: Option<String>,
    },
}
#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    media_server::logging::init();
    let cli = Cli::parse();
    if let Command::Announce {
        origin,
        address,
        ca,
    } = &cli.command
    {
        return media_server::discovery::announce(origin, *address, ca.as_deref()).await;
    }
    if let Command::Init { directory } = &cli.command {
        let created = media_server::config::initialize_secrets(directory)?;
        tracing::info!(created = ?created, "Secrets ready");
        return Ok(());
    }
    if let Command::Openapi { output } = &cli.command {
        let document = media_server::api::document().map_err(anyhow::Error::msg)?;
        std::fs::write(output, serde_json::to_string_pretty(&document)? + "\n")?;
        return Ok(());
    }
    let config = Config::load()?;
    if matches!(cli.command, Command::Healthcheck) {
        let mut endpoint = url::Url::parse(&format!("http://{}/health/ready", config.listen))?;
        match endpoint.host() {
            Some(url::Host::Ipv4(address)) if address.is_unspecified() => {
                endpoint.set_host(Some("127.0.0.1"))?;
            }
            Some(url::Host::Ipv6(address)) if address.is_unspecified() => {
                endpoint.set_host(Some("[::1]"))?;
            }
            _ => {}
        }
        let response = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(3))
            .redirect(reqwest::redirect::Policy::none())
            .no_proxy()
            .build()?
            .get(endpoint)
            .send()
            .await?;
        anyhow::ensure!(response.status().is_success(), "Server is not ready");
        return Ok(());
    }
    let migrate = matches!(cli.command, Command::Migrate) || config.auto_migrate;
    let state = media_server::connect(config, migrate).await?;
    match cli.command {
        Command::Serve => {
            media_server::auth::setup::announce(&state).await?;
            let listener = tokio::net::TcpListener::bind(&state.config.listen).await?;
            tracing::info!(listen=%state.config.listen,"Server listening");
            let monitoring = tokio::spawn(media_server::mimorii::run(state.clone()));
            let licence = tokio::spawn(media_server::billing::run(state.clone()));
            let identity = tokio::spawn(media_server::auth::identity_provider::maintain(
                state.clone(),
            ));
            let encoder =
                tokio::spawn(media_server::playback::cache::verify_encoder(state.clone()));
            axum::serve(
                listener,
                media_server::router(state)?
                    .into_make_service_with_connect_info::<std::net::SocketAddr>(),
            )
            .with_graceful_shutdown(async {
                let _ = tokio::signal::ctrl_c().await;
            })
            .await?;
            monitoring.abort();
            licence.abort();
            identity.abort();
            encoder.abort();
        }
        Command::Worker => {
            if state.config.encoder.is_some() {
                media_server::hardware::diagnose(&state).await?;
            }
            tokio::spawn(media_server::jobs::run(state)).await??;
        }
        Command::Migrate => {}
        Command::Admin(Admin::Diagnose) => {
            println!("{}", media_server::hardware::diagnose(&state).await?)
        }
        Command::Admin(Admin::RecoveryLink { email, account }) => {
            let link = media_server::auth::setup::recovery_link(&state, &email, account.as_deref())
                .await?;
            println!("{link}");
        }
        Command::Healthcheck
        | Command::Openapi { .. }
        | Command::Announce { .. }
        | Command::Init { .. } => unreachable!(),
    }
    Ok(())
}
