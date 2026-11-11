use super::{Invocation, Models, Package, SignInPrompt, Tool, failure, https_link, package};
use crate::ai::{Answer, Failure, Prompt, json_in_text};
use anyhow::{Context, Result};
use serde_json::Value;
use std::{ffi::OsString, path::Path};

pub(in crate::ai) struct Codex;

const PACKAGES: [Package; 3] = [
    Package {
        platform: "linux-x64",
        version: "0.167.1",
        tarball: "https://registry.npmjs.org/@openai/codex/-/codex-0.167.1-linux-x64.tgz",
        integrity: "sha512-qZteglyvMCj1QVymMyPyKdtw38HaXCv5gvw8WN+N0+JJstu3k/d8xiYj9ciL7OwFLhcujgP8bCGJgaREeqrHkw==",
        entry: "package/vendor/x86_64-unknown-linux-musl/bin/codex",
    },
    Package {
        platform: "linux-arm64",
        version: "0.167.1",
        tarball: "https://registry.npmjs.org/@openai/codex/-/codex-0.167.1-linux-arm64.tgz",
        integrity: "sha512-z13jj4X4GDk7CTd1kXHkhXC8Gj8zomd1jYsU2//0KjevbLelPxowWLSTqIcR1rarJCtzveBHsS8gR7B9pAWB0g==",
        entry: "package/vendor/aarch64-unknown-linux-musl/bin/codex",
    },
    Package {
        platform: "win32-x64",
        version: "0.167.1",
        tarball: "https://registry.npmjs.org/@openai/codex/-/codex-0.167.1-win32-x64.tgz",
        integrity: "sha512-yvUA7s46paDIT5I3Phz8KcoGpSGlWR3pOS0npqQ3LQMpjtTOBWoLPRdjuoKVreuKIuOLDMxwWCID4nwojbbrSA==",
        entry: "package/vendor/x86_64-pc-windows-msvc/bin/codex.exe",
    },
];

const CONFIGURATION: &str = "cli_auth_credentials_store = \"file\"\ncheck_for_update_on_startup = false\napproval_policy = \"never\"\nsandbox_mode = \"read-only\"\nweb_search = \"disabled\"\nmodel_reasoning_effort = \"low\"\n\n[history]\npersistence = \"none\"\n";

const DISABLED_FEATURES: [&str; 15] = [
    "shell_tool",
    "unified_exec",
    "view_image",
    "apps",
    "plugins",
    "multi_agent",
    "browser_use",
    "computer_use",
    "in_app_browser",
    "in_app_local_automation",
    "image_generation",
    "skill_mcp_dependency_install",
    "code_mode_host",
    "hooks",
    "daemon_auto_start",
];

impl Tool for Codex {
    fn package(&self) -> Option<&'static Package> {
        package(&PACKAGES)
    }

    fn environment(&self, home: &Path) -> Vec<(&'static str, OsString)> {
        vec![("CODEX_HOME", home.join("codex").into())]
    }

    fn prepare(&self, home: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(home.join("codex"))?;
        std::fs::write(home.join("codex").join("config.toml"), CONFIGURATION)
    }

    fn sign_in(&self) -> &'static [&'static str] {
        &["login", "--device-auth"]
    }

    fn sign_in_prompt(&self, output: &str) -> Option<SignInPrompt> {
        let url = https_link(output, "auth.openai.com")?;
        let after = &output[output.find("one-time code")?..];
        let code = regex::Regex::new(r"\b[A-Z0-9]{4,5}-[A-Z0-9]{4,6}\b")
            .ok()?
            .find(after)?
            .as_str()
            .to_owned();
        Some(SignInPrompt {
            url,
            code: Some(code),
        })
    }

    fn models(&self) -> Models {
        Models::Listed {
            arguments: &["debug", "models"],
            parse: listed_models,
        }
    }

    fn recommended_model(&self, models: &[String]) -> Option<String> {
        models.first().cloned()
    }

    fn invocation(
        &self,
        prompt: &Prompt<'_>,
        model: Option<&str>,
        workspace: &Path,
    ) -> Result<Invocation> {
        let schema = workspace.join("schema.json");
        std::fs::write(&schema, prompt.schema.to_string()).context("Schema unavailable")?;
        let mut arguments: Vec<OsString> = [
            "exec",
            "--ephemeral",
            "--skip-git-repo-check",
            "--ignore-rules",
            "--sandbox",
            "read-only",
            "--color",
            "never",
            "--json",
        ]
        .into_iter()
        .map(OsString::from)
        .collect();
        arguments.extend([
            "--output-schema".into(),
            schema.into(),
            "--output-last-message".into(),
            workspace.join("answer.txt").into(),
            "--cd".into(),
            workspace.into(),
        ]);
        for feature in DISABLED_FEATURES {
            arguments.extend(["--disable".into(), feature.into()]);
        }
        if let Some(model) = model {
            arguments.extend(["--model".into(), model.into()]);
        }
        arguments.push("-".into());
        Ok(Invocation {
            arguments,
            input: format!("{}\n\n{}", prompt.instructions, prompt.input),
        })
    }

    fn answer(&self, stdout: &str, workspace: &Path) -> Result<Answer, Failure> {
        let text = std::fs::read_to_string(workspace.join("answer.txt")).unwrap_or_default();
        match json_in_text(&text) {
            Some(value) => Ok(Answer { value, model: None }),
            None => Err(failure(stdout)),
        }
    }
}

fn listed_models(output: &str) -> Vec<String> {
    let catalog: Value = serde_json::from_str(output).unwrap_or_default();
    let mut models: Vec<(i64, String)> = catalog["models"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|model| model["visibility"] == "list")
        .filter_map(|model| {
            Some((
                model["priority"].as_i64().unwrap_or(i64::MAX),
                model["slug"].as_str()?.to_owned(),
            ))
        })
        .collect();
    models.sort();
    models.into_iter().map(|(_, slug)| slug).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::cli::strip_terminal_codes;

    #[test]
    fn device_codes_are_read_from_the_login_output() {
        let output = strip_terminal_codes(
            "Follow these steps to sign in with ChatGPT using device code authorization:\n\n1. Open this link in your browser and sign in to your account\n   \u{1b}[94mhttps://auth.openai.com/codex/device\u{1b}[0m\n\n2. Enter this one-time code \u{1b}[90m(expires in 15 minutes)\u{1b}[0m\n   \u{1b}[94mC8AC-3TJ97\u{1b}[0m\n",
        );
        assert_eq!(
            Codex.sign_in_prompt(&output),
            Some(SignInPrompt {
                url: "https://auth.openai.com/codex/device".into(),
                code: Some("C8AC-3TJ97".into()),
            })
        );
        assert_eq!(Codex.sign_in_prompt("Welcome to Codex"), None);
    }

    #[test]
    fn listed_models_follow_the_catalog_priority_and_skip_hidden_ones() {
        let output = r#"{"models":[
            {"slug":"gpt-5.6-terra","visibility":"list","priority":3},
            {"slug":"gpt-reserve","visibility":"hide","priority":1},
            {"slug":"gpt-6-luna","visibility":"list","priority":2}
        ]}"#;
        let models = listed_models(output);
        assert_eq!(models, ["gpt-6-luna", "gpt-5.6-terra"]);
        assert_eq!(
            Codex.recommended_model(&models).as_deref(),
            Some("gpt-6-luna")
        );
        assert!(listed_models("not json").is_empty());
    }
}
