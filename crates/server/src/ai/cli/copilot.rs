use super::{Invocation, Models, Package, SignInPrompt, Tool, failure, https_link, package};
use crate::ai::{Answer, Failure, Prompt, json_in_text};
use anyhow::Result;
use serde_json::Value;
use std::{ffi::OsString, path::Path};

pub(in crate::ai) struct Copilot;

const PACKAGES: [Package; 3] = [
    Package {
        platform: "linux-x64",
        version: "1.0.109",
        tarball: "https://registry.npmjs.org/@github/copilot-linux-x64/-/copilot-linux-x64-1.0.109.tgz",
        integrity: "sha512-G7vaobcG8wht/jHoJDIa/btLPAdGsC1Le6VR+a64POG4Wj5s+F7G2o3oA2ivnTQdwvqwksSf75j29aThzbt67Q==",
        entry: "package/copilot",
    },
    Package {
        platform: "linux-arm64",
        version: "1.0.109",
        tarball: "https://registry.npmjs.org/@github/copilot-linux-arm64/-/copilot-linux-arm64-1.0.109.tgz",
        integrity: "sha512-K8PLI1F5Un4XbA13E3SZolOG09h5TdoAskZm37DZEWUlYEnWi3Kk4UlJnIndmm7XSmn30jm11UmojxpwcRWu4Q==",
        entry: "package/copilot",
    },
    Package {
        platform: "win32-x64",
        version: "1.0.109",
        tarball: "https://registry.npmjs.org/@github/copilot-win32-x64/-/copilot-win32-x64-1.0.109.tgz",
        integrity: "sha512-NFErPWrWc7ky/PxYb+X/2oJXJ6amJBSHm6BMYhMDsm8MnWdxzrCcdlK55wL7+dyJh7eRB5pVt4dDb/f1mkbDbw==",
        entry: "package/copilot.exe",
    },
];

impl Tool for Copilot {
    fn package(&self) -> Option<&'static Package> {
        package(&PACKAGES)
    }

    fn environment(&self, home: &Path) -> Vec<(&'static str, OsString)> {
        vec![
            ("COPILOT_HOME", home.join("copilot").into()),
            ("COPILOT_AUTO_UPDATE", "false".into()),
        ]
    }

    fn prepare(&self, home: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(home.join("copilot"))
    }

    fn sign_in(&self) -> &'static [&'static str] {
        &["login", "--device-code"]
    }

    fn sign_in_prompt(&self, output: &str) -> Option<SignInPrompt> {
        let url = https_link(output, "github.com")?;
        let after = &output[output.find("enter code")?..];
        let code = regex::Regex::new(r"\b[A-Z0-9]{4}-[A-Z0-9]{4}\b")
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
            arguments: &["help", "config"],
            parse: listed_models,
        }
    }

    fn recommended_model(&self, _models: &[String]) -> Option<String> {
        None
    }

    fn invocation(
        &self,
        prompt: &Prompt<'_>,
        model: Option<&str>,
        _workspace: &Path,
    ) -> Result<Invocation> {
        let mut arguments: Vec<OsString> = [
            "--silent",
            "--output-format",
            "json",
            "--stream",
            "off",
            "--no-custom-instructions",
            "--disable-builtin-mcps",
            "--available-tools=",
            "--disable-client-telemetry",
            "--log-level",
            "none",
        ]
        .into_iter()
        .map(OsString::from)
        .collect();
        if let Some(model) = model {
            arguments.push(format!("--model={model}").into());
        }
        Ok(Invocation {
            arguments,
            input: format!(
                "{}\n\nReply with only one JSON object that matches this JSON Schema:\n{}\n\n{}",
                prompt.instructions, prompt.schema, prompt.input
            ),
        })
    }

    fn answer(&self, stdout: &str, _workspace: &Path) -> Result<Answer, Failure> {
        let message = stdout
            .lines()
            .rev()
            .filter_map(|line| serde_json::from_str::<Value>(line).ok())
            .find(|event| event["type"] == "assistant.message")
            .ok_or_else(|| failure(stdout))?;
        let value = message["data"]["content"]
            .as_str()
            .and_then(json_in_text)
            .ok_or_else(|| anyhow::anyhow!("Answer is not JSON"))?;
        Ok(Answer {
            value,
            model: message["data"]["model"].as_str().map(str::to_owned),
        })
    }
}

fn listed_models(output: &str) -> Vec<String> {
    let Some(start) = output.find("`model`:") else {
        return Vec::new();
    };
    output[start..]
        .lines()
        .skip(1)
        .map(str::trim)
        .take_while(|line| line.starts_with("- \""))
        .filter_map(|line| line.strip_prefix("- \"")?.strip_suffix('"'))
        .filter(|model| !model.is_empty() && model.len() <= 200)
        .map(str::to_owned)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn device_codes_are_read_from_the_login_output() {
        let output = "Package extraction took 5041ms\nTo authenticate, visit https://github.com/login/device and enter code 09B6-83EC\nWaiting for authorization...\n";
        assert_eq!(
            Copilot.sign_in_prompt(output),
            Some(SignInPrompt {
                url: "https://github.com/login/device".into(),
                code: Some("09B6-83EC".into()),
            })
        );
    }

    #[test]
    fn models_are_read_from_the_configuration_help() {
        let output = "  `mouse`: whether to use the mouse.

  `model`: AI model to use for Copilot CLI.
    - \"claude-sonnet-5.5\"
    - \"gpt-6.1-sol\"

  `contextTier`: context window tier.
    - \"default\"
";
        assert_eq!(listed_models(output), ["claude-sonnet-5.5", "gpt-6.1-sol"]);
        assert!(listed_models("no models").is_empty());
    }

    #[test]
    fn the_last_assistant_message_is_the_answer() {
        let stdout = [
            json!({"type":"user.message","data":{"content":"question"}}),
            json!({"type":"assistant.message","data":{"model":"claude-sonnet-5.5","content":"{\"verdict\":\"different\"}"}}),
            json!({"type":"result","exitCode":0}),
        ]
        .map(|event| event.to_string())
        .join("\n");
        let answer = Copilot.answer(&stdout, Path::new(".")).unwrap();
        assert_eq!(answer.value, json!({"verdict":"different"}));
        assert_eq!(answer.model.as_deref(), Some("claude-sonnet-5.5"));
    }
}
