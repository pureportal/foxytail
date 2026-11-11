pub(super) mod claude_code;
pub(super) mod codex;
pub(super) mod copilot;

use super::{Answer, Failure, Prompt, Provider, install};
use crate::AppState;
use anyhow::{Context, Result, anyhow};
use serde::Serialize;
use std::{
    ffi::OsString,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWriteExt};
use uuid::Uuid;

const ANSWER_TIMEOUT: Duration = Duration::from_secs(240);
const LIST_TIMEOUT: Duration = Duration::from_secs(60);
const OUTPUT_LIMIT: u64 = 8 * 1024 * 1024;
const PASSED_VARIABLES: [&str; 18] = [
    "PATH",
    "SystemRoot",
    "WINDIR",
    "COMSPEC",
    "PATHEXT",
    "LANG",
    "LC_ALL",
    "SSL_CERT_FILE",
    "SSL_CERT_DIR",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "no_proxy",
    "TZ",
];

pub(super) const PLATFORM: &str = if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
    "linux-x64"
} else if cfg!(all(target_os = "linux", target_arch = "aarch64")) {
    "linux-arm64"
} else if cfg!(all(target_os = "windows", target_arch = "x86_64")) {
    "win32-x64"
} else {
    "unsupported"
};

pub(super) struct Package {
    pub platform: &'static str,
    pub version: &'static str,
    pub tarball: &'static str,
    pub integrity: &'static str,
    pub entry: &'static str,
}

pub(super) fn package(packages: &'static [Package]) -> Option<&'static Package> {
    packages.iter().find(|package| package.platform == PLATFORM)
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct SignInPrompt {
    pub url: String,
    pub code: Option<String>,
}

pub(super) struct Invocation {
    pub arguments: Vec<OsString>,
    pub input: String,
}

pub(super) enum Models {
    Fixed(&'static [&'static str]),
    Listed {
        arguments: &'static [&'static str],
        parse: fn(&str) -> Vec<String>,
    },
}

pub(super) trait Tool: Sync {
    fn package(&self) -> Option<&'static Package>;
    fn environment(&self, home: &Path) -> Vec<(&'static str, OsString)>;
    fn prepare(&self, _home: &Path) -> std::io::Result<()> {
        Ok(())
    }
    fn sign_in(&self) -> &'static [&'static str];
    fn sign_in_prompt(&self, output: &str) -> Option<SignInPrompt>;
    fn models(&self) -> Models;
    fn recommended_model(&self, models: &[String]) -> Option<String>;
    fn invocation(
        &self,
        prompt: &Prompt<'_>,
        model: Option<&str>,
        workspace: &Path,
    ) -> Result<Invocation>;
    fn answer(&self, stdout: &str, workspace: &Path) -> Result<Answer, Failure>;
}

pub(super) fn root(state: &AppState) -> PathBuf {
    state.config.data_root.join("ai")
}

pub(super) fn home(state: &AppState, provider: Provider) -> PathBuf {
    root(state).join("homes").join(provider.key())
}

pub(super) fn environment(tool: &dyn Tool, home: &Path) -> Vec<(OsString, OsString)> {
    let temporary = home.join("tmp");
    let mut variables: Vec<(OsString, OsString)> = PASSED_VARIABLES
        .iter()
        .filter_map(|name| std::env::var_os(name).map(|value| (OsString::from(name), value)))
        .collect();
    for name in ["HOME", "USERPROFILE"] {
        variables.push((name.into(), home.into()));
    }
    for (name, directory) in [
        ("APPDATA", "AppData/Roaming"),
        ("LOCALAPPDATA", "AppData/Local"),
        ("XDG_CONFIG_HOME", ".config"),
        ("XDG_CACHE_HOME", ".cache"),
        ("XDG_DATA_HOME", ".local/share"),
        ("XDG_STATE_HOME", ".local/state"),
    ] {
        variables.push((name.into(), home.join(directory).into()));
    }
    for name in ["TMPDIR", "TEMP", "TMP"] {
        variables.push((name.into(), temporary.clone().into()));
    }
    variables.extend(
        tool.environment(home)
            .into_iter()
            .map(|(name, value)| (OsString::from(name), value)),
    );
    variables
}

pub(super) fn prepare_home(tool: &dyn Tool, home: &Path) -> std::io::Result<()> {
    for directory in [
        "tmp",
        "AppData/Roaming",
        "AppData/Local",
        ".config",
        ".cache",
        ".local/share",
        ".local/state",
    ] {
        std::fs::create_dir_all(home.join(directory))?;
    }
    tool.prepare(home)
}

pub(super) fn command(
    program: &Path,
    tool: &dyn Tool,
    home: &Path,
    directory: &Path,
) -> tokio::process::Command {
    let mut command = tokio::process::Command::new(program);
    command
        .current_dir(directory)
        .env_clear()
        .envs(environment(tool, home))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    command
}

async fn read_limited(stream: impl AsyncRead + Unpin) -> Result<String> {
    let mut bytes = Vec::new();
    stream
        .take(OUTPUT_LIMIT + 1)
        .read_to_end(&mut bytes)
        .await?;
    anyhow::ensure!(bytes.len() as u64 <= OUTPUT_LIMIT, "Output too large");
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

pub(super) async fn complete(
    state: &AppState,
    provider: Provider,
    tool: &dyn Tool,
    model: Option<&str>,
    prompt: &Prompt<'_>,
) -> Result<Answer, Failure> {
    let program = match install::installed(state, provider, tool) {
        Some(program) => program,
        None => install::install(state, provider, tool).await?,
    };
    let home = home(state, provider);
    prepare_home(tool, &home).context("Tool home unavailable")?;
    let workspace = root(state).join("runs").join(Uuid::new_v4().to_string());
    tokio::fs::create_dir_all(&workspace)
        .await
        .context("Workspace unavailable")?;
    let outcome = answer(&program, tool, &home, &workspace, model, prompt).await;
    if let Err(error) = tokio::fs::remove_dir_all(&workspace).await {
        tracing::warn!(error_code = "ai_workspace_cleanup_failed", cause = %error, "AI workspace cleanup failed");
    }
    outcome
}

async fn answer(
    program: &Path,
    tool: &dyn Tool,
    home: &Path,
    workspace: &Path,
    model: Option<&str>,
    prompt: &Prompt<'_>,
) -> Result<Answer, Failure> {
    let invocation = tool.invocation(prompt, model, workspace)?;
    let (success, output, errors) = execute(
        command(program, tool, home, workspace).args(&invocation.arguments),
        &invocation.input,
        ANSWER_TIMEOUT,
    )
    .await?;
    if !success {
        return Err(failure(&format!("{output}\n{errors}")));
    }
    tool.answer(&output, workspace)
}

pub(super) async fn models(program: &Path, tool: &dyn Tool, home: &Path) -> Result<Vec<String>> {
    let mut models = match tool.models() {
        Models::Fixed(models) => models.iter().map(|model| (*model).to_owned()).collect(),
        Models::Listed { arguments, parse } => {
            let (success, output, _) = execute(
                command(program, tool, home, home).args(arguments),
                "",
                LIST_TIMEOUT,
            )
            .await?;
            anyhow::ensure!(success, "Model list unavailable");
            parse(&output)
        }
    };
    models.dedup();
    models.truncate(200);
    Ok(models)
}

async fn execute(
    command: &mut tokio::process::Command,
    input: &str,
    timeout: Duration,
) -> Result<(bool, String, String)> {
    let mut child = command
        .spawn()
        .context("Command line tool could not start")?;
    let mut stdin = child.stdin.take().context("Input unavailable")?;
    let stdout = child.stdout.take().context("Output unavailable")?;
    let stderr = child.stderr.take().context("Output unavailable")?;
    tokio::time::timeout(timeout, async {
        let write = async {
            stdin.write_all(input.as_bytes()).await?;
            stdin.shutdown().await?;
            drop(stdin);
            Ok::<_, anyhow::Error>(())
        };
        let (_, output, errors) =
            tokio::try_join!(write, read_limited(stdout), read_limited(stderr))?;
        let status = child.wait().await?;
        Ok((status.success(), output, errors))
    })
    .await
    .map_err(|_| anyhow!("Command line tool timed out"))?
}

pub(super) fn failure(text: &str) -> Failure {
    let text = text.to_lowercase();
    let signed_out = [
        "unauthorized",
        "not logged in",
        "not signed in",
        "not authenticated",
        "authentication_error",
        "invalid_api_key",
        "login required",
        "please log in",
        "\"status\":401",
        "status 401",
        "api_error_status\":401",
    ];
    let limited = [
        "rate limit",
        "rate_limit",
        "usage limit",
        "usage_limit",
        "quota",
        "too many requests",
        "\"status\":429",
        "status 429",
        "api_error_status\":429",
    ];
    if signed_out.iter().any(|marker| text.contains(marker)) {
        Failure::SignedOut
    } else if limited.iter().any(|marker| text.contains(marker)) {
        Failure::Limited
    } else {
        Failure::Unavailable(anyhow!("Command line tool failed"))
    }
}

pub(super) fn strip_terminal_codes(text: &str) -> String {
    let mut clean = String::with_capacity(text.len());
    let mut characters = text.chars().peekable();
    while let Some(character) = characters.next() {
        if character == '\u{1b}' {
            if characters.peek() == Some(&'[') {
                characters.next();
                for next in characters.by_ref() {
                    if next.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            continue;
        }
        clean.push(character);
    }
    clean
}

pub(super) fn https_link(text: &str, host: &str) -> Option<String> {
    text.split_whitespace()
        .map(|word| {
            word.trim_matches(|c: char| matches!(c, '(' | ')' | '<' | '>' | '"' | '\'' | ',' | '.'))
        })
        .filter_map(|word| url::Url::parse(word).ok())
        .find(|url| url.scheme() == "https" && url.host_str() == Some(host))
        .map(String::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminal_colors_are_removed() {
        assert_eq!(
            strip_terminal_codes("\u{1b}[94mhttps://auth.openai.com/codex/device\u{1b}[0m"),
            "https://auth.openai.com/codex/device"
        );
    }

    #[test]
    fn links_are_accepted_only_for_the_expected_host() {
        assert_eq!(
            https_link(
                "visit https://github.com/login/device and enter",
                "github.com"
            )
            .as_deref(),
            Some("https://github.com/login/device")
        );
        assert_eq!(
            https_link("visit https://evil.example/login", "github.com"),
            None
        );
        assert_eq!(
            https_link("visit http://github.com/login/device", "github.com"),
            None
        );
    }

    #[test]
    fn failures_are_classified_from_tool_output() {
        assert!(matches!(
            failure("Error: Not logged in"),
            Failure::SignedOut
        ));
        assert!(matches!(
            failure("{\"status\":429,\"error\":\"usage_limit_reached\"}"),
            Failure::Limited
        ));
        assert!(matches!(failure("panic"), Failure::Unavailable(_)));
    }
}
