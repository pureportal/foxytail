#![deny(clippy::large_futures)]

use clap::{Parser, Subcommand};
use media_server::{auth::setup::SetupAccount, config::Config};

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
    Openapi,
    #[command(subcommand)]
    Admin(Admin),
}
#[derive(Subcommand)]
enum Admin {
    Diagnose,
    Bootstrap {
        #[arg(long, default_value = "admin")]
        username: String,
        #[arg(long, env = "MEDIA_BOOTSTRAP_PASSWORD", hide_env_values = true)]
        password: String,
    },
    ResetPassword {
        #[arg(long)]
        username: String,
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
    if matches!(cli.command, Command::Openapi) {
        println!(
            "{}",
            serde_json::to_string_pretty(&media_server::api::document())?
        );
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
            let listener = tokio::net::TcpListener::bind(&state.config.listen).await?;
            tracing::info!(listen=%state.config.listen,"Server listening");
            let monitoring = tokio::spawn(media_server::mimorii::run(state.clone()));
            let licence = tokio::spawn(media_server::billing::run(state.clone()));
            axum::serve(
                listener,
                media_server::router(state)
                    .into_make_service_with_connect_info::<std::net::SocketAddr>(),
            )
            .with_graceful_shutdown(async {
                let _ = tokio::signal::ctrl_c().await;
            })
            .await?;
            monitoring.abort();
            licence.abort();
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
        Command::Admin(Admin::Bootstrap { username, password }) => {
            let id =
                media_server::auth::setup::bootstrap(&state, SetupAccount { username, password })
                    .await
                    .map_err(|error| anyhow::anyhow!("{}", error.1))?;
            tracing::info!(account_id=%id,"Administrator created");
        }
        Command::Admin(Admin::ResetPassword { username }) => {
            let password = media_server::config::secret("MEDIA_RECOVERY_PASSWORD")?;
            let id = media_server::auth::recovery::reset_password(&state, &username, password)
                .await
                .map_err(|error| anyhow::anyhow!("{}", error.1))?;
            tracing::info!(account_id=%id,"Password reset; account sessions revoked");
        }
        Command::Healthcheck
        | Command::Openapi
        | Command::Announce { .. }
        | Command::Init { .. } => unreachable!(),
    }
    Ok(())
}
