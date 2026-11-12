use super::{Invocation, Models, Package, SignInPrompt, Tool, failure, https_link, package};
use crate::ai::{Answer, Failure, Query};
use anyhow::Result;
use serde_json::Value;
use std::{ffi::OsString, path::Path};

pub(in crate::ai) struct ClaudeCode;

const MODELS: [&str; 3] = ["sonnet", "opus", "haiku"];

const PACKAGES: [Package; 3] = [
    Package {
        platform: "linux-x64",
        version: "2.1.322",
        tarball: "https://registry.npmjs.org/@anthropic-ai/claude-code-linux-x64/-/claude-code-linux-x64-2.1.322.tgz",
        integrity: "sha512-0DoaNAXLWCYYIGachWBCkTUsS8dOOgvk4R2fFKdrLejO9XlRTwaWUMD9ONdDmv0csdpwxj4qLUN6zWMaG2Sz6g==",
        entry: "package/claude",
    },
    Package {
        platform: "linux-arm64",
        version: "2.1.322",
        tarball: "https://registry.npmjs.org/@anthropic-ai/claude-code-linux-arm64/-/claude-code-linux-arm64-2.1.322.tgz",
        integrity: "sha512-YYNp1op87WWcBEE6jC1neOjMDPdn4Iy+kUHyFcI1GsLl4IwH7EjZlwVKcpsZqVbE0IXEFaOldmyOHC1y3j18Ag==",
        entry: "package/claude",
    },
    Package {
        platform: "win32-x64",
        version: "2.1.322",
        tarball: "https://registry.npmjs.org/@anthropic-ai/claude-code-win32-x64/-/claude-code-win32-x64-2.1.322.tgz",
        integrity: "sha512-MCf137rbW8N6PjmF04HHmKfc+yKHu8w3Uq0yqkIj5snr3KHAL4et+H5bMe05DgFmjdnRoXIVcaXg4QXgHNUw4A==",
        entry: "package/claude.exe",
    },
];

impl Tool for ClaudeCode {
    fn package(&self) -> Option<&'static Package> {
        package(&PACKAGES)
    }

    fn environment(&self, home: &Path) -> Vec<(&'static str, OsString)> {
        let configuration: OsString = home.join("claude").into();
        vec![
            ("CLAUDE_CONFIG_DIR", configuration.clone()),
            ("CLAUDE_SECURESTORAGE_CONFIG_DIR", configuration),
            ("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1".into()),
            ("DISABLE_AUTOUPDATER", "1".into()),
            ("CLAUDE_CODE_DISABLE_AUTO_MEMORY", "1".into()),
            ("CLAUDE_CODE_DISABLE_CLAUDE_MDS", "1".into()),
        ]
    }

    fn prepare(&self, home: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(home.join("claude"))
    }

    fn sign_in(&self) -> &'static [&'static str] {
        &["auth", "login", "--claudeai"]
    }

    fn sign_in_prompt(&self, output: &str) -> Option<SignInPrompt> {
        https_link(output, "claude.com")
            .or_else(|| https_link(output, "claude.ai"))
            .map(|url| SignInPrompt { url, code: None })
    }

    fn models(&self) -> Models {
        Models::Fixed(&MODELS)
    }

    fn recommended_model(&self, _models: &[String]) -> Option<String> {
        Some(MODELS[0].into())
    }

    fn invocation(
        &self,
        query: &Query<'_>,
        model: Option<&str>,
        _workspace: &Path,
    ) -> Result<Invocation> {
        let tools = if query.web_search { "WebSearch" } else { "" };
        let arguments = ["-p", "--output-format", "json", "--model"]
            .into_iter()
            .map(OsString::from)
            .chain([OsString::from(model.unwrap_or(MODELS[0]))])
            .chain(["--tools", tools, "--allowedTools", tools].map(OsString::from))
            .chain(
                [
                    "--effort",
                    "low",
                    "--strict-mcp-config",
                    "--mcp-config",
                    "{\"mcpServers\":{}}",
                    "--setting-sources",
                    "",
                    "--no-session-persistence",
                    "--disable-slash-commands",
                    "--json-schema",
                ]
                .into_iter()
                .map(OsString::from),
            )
            .chain([
                query.schema.to_string().into(),
                "--system-prompt".into(),
                query.instructions.into(),
            ])
            .collect();
        Ok(Invocation {
            arguments,
            input: query.input.to_owned(),
        })
    }

    fn answer(&self, stdout: &str, _workspace: &Path) -> Result<Answer, Failure> {
        let result: Value = serde_json::from_str(stdout.trim()).map_err(|_| failure(stdout))?;
        if result["is_error"] != false || result["subtype"] != "success" {
            return Err(failure(stdout));
        }
        let value = result["structured_output"].clone();
        if !value.is_object() {
            return Err(anyhow::anyhow!("Structured answer missing").into());
        }
        Ok(Answer {
            value,
            model: result["modelUsage"]
                .as_object()
                .and_then(|usage| usage.keys().next().cloned()),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_sign_in_page_is_read_from_the_login_output() {
        let output = "Opening browser to sign in…\nIf the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&client_id=abc&state=xyz\nPaste code here if prompted > ";
        assert_eq!(
            ClaudeCode.sign_in_prompt(output),
            Some(SignInPrompt {
                url: "https://claude.com/cai/oauth/authorize?code=true&client_id=abc&state=xyz"
                    .into(),
                code: None,
            })
        );
    }

    #[test]
    fn structured_results_are_read_and_errors_are_classified() {
        let stdout = json!({"type":"result","subtype":"success","is_error":false,
            "structured_output":{"verdict":"same"},"modelUsage":{"claude-sonnet-5-5":{}}})
        .to_string();
        let answer = ClaudeCode.answer(&stdout, Path::new(".")).unwrap();
        assert_eq!(answer.value, json!({"verdict":"same"}));
        assert_eq!(answer.model.as_deref(), Some("claude-sonnet-5-5"));
        let limited =
            json!({"type":"result","subtype":"error","is_error":true,"api_error_status":429})
                .to_string();
        assert!(matches!(
            ClaudeCode.answer(&limited, Path::new(".")),
            Err(Failure::Limited)
        ));
    }
}
