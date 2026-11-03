use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader};

pub(super) struct Command {
    pub arguments: Value,
    pub optional_property: bool,
}

pub(super) async fn exchange<S>(stream: S, commands: &[Command]) -> Result<Vec<Value>, String>
where
    S: AsyncRead + AsyncWrite + Unpin,
{
    if commands.is_empty() || commands.len() > 5 {
        return Err("Invalid player command count".into());
    }
    tokio::time::timeout(std::time::Duration::from_secs(3), async {
        let (reader, mut writer) = tokio::io::split(stream);
        for (index, command) in commands.iter().enumerate() {
            let request = json!({"command": command.arguments, "request_id": index + 1});
            writer
                .write_all(format!("{request}\n").as_bytes())
                .await
                .map_err(|_| "Player command failed")?;
        }
        writer.flush().await.map_err(|_| "Player command failed")?;
        let mut reader = BufReader::new(reader);
        let mut responses = vec![None; commands.len()];
        for _ in 0..64 {
            let mut bytes = Vec::new();
            (&mut reader)
                .take(8193)
                .read_until(b'\n', &mut bytes)
                .await
                .map_err(|_| "Player response failed")?;
            if bytes.is_empty() || bytes.len() > 8192 || bytes.last() != Some(&b'\n') {
                return Err("Invalid player response");
            }
            let response: Value =
                serde_json::from_slice(&bytes).map_err(|_| "Invalid player response")?;
            let Some(id) = response["request_id"].as_u64() else {
                continue;
            };
            if id == 0 || id > commands.len() as u64 {
                continue;
            }
            let index = id as usize - 1;
            if responses[index].is_some() {
                return Err("Duplicate player response");
            }
            let value = match response["error"].as_str() {
                Some("success") => response["data"].clone(),
                Some("property unavailable") if commands[index].optional_property => Value::Null,
                _ => return Err("Player rejected command"),
            };
            responses[index] = Some(value);
            if responses.iter().all(Option::is_some) {
                return Ok(responses.into_iter().flatten().collect());
            }
        }
        Err("Too many player responses")
    })
    .await
    .map_err(|_| "Player command timed out".to_owned())?
    .map_err(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn command(optional_property: bool) -> Command {
        Command {
            arguments: json!(["get_property", "time-pos"]),
            optional_property,
        }
    }

    async fn response_test(response: &[u8], commands: &[Command]) -> Result<Vec<Value>, String> {
        let (client, mut server) = tokio::io::duplex(16384);
        server.write_all(response).await.unwrap();
        let count = commands.len();
        let writer = tokio::spawn(async move {
            let mut reader = BufReader::new(server);
            for _ in 0..count {
                let mut line = String::new();
                if reader.read_line(&mut line).await.unwrap_or(0) == 0 {
                    break;
                }
            }
        });
        let result = exchange(client, commands).await;
        writer.await.unwrap();
        result
    }

    #[tokio::test]
    async fn correlates_acknowledgements_around_events() {
        let result = response_test(
            b"{\"event\":\"file-loaded\"}\n{\"request_id\":2,\"error\":\"success\",\"data\":12}\n{\"request_id\":1,\"error\":\"success\",\"data\":4}\n",
            &[command(false), command(false)],
        )
        .await
        .unwrap();
        assert_eq!(result, vec![json!(4), json!(12)]);
    }

    #[tokio::test]
    async fn only_optional_properties_accept_unavailable() {
        let reply = b"{\"request_id\":1,\"error\":\"property unavailable\"}\n";
        assert_eq!(
            response_test(reply, &[command(true)]).await.unwrap(),
            vec![Value::Null]
        );
        assert!(response_test(reply, &[command(false)]).await.is_err());
        assert!(
            response_test(
                b"{\"request_id\":1,\"error\":\"command not found\"}\n",
                &[command(true)]
            )
            .await
            .is_err()
        );
    }

    #[tokio::test]
    async fn bounds_untrusted_messages_and_rejects_duplicates() {
        let oversized = vec![b'x'; 8193];
        assert!(response_test(&oversized, &[command(false)]).await.is_err());
        assert!(
            response_test(b"not-json\n", &[command(false)])
                .await
                .is_err()
        );
        assert!(response_test(b"{\"request_id\":1,\"error\":\"success\"}\n{\"request_id\":1,\"error\":\"success\"}\n", &[command(false), command(false)]).await.is_err());
        let events = b"{\"event\":\"tick\"}\n".repeat(64);
        assert!(response_test(&events, &[command(false)]).await.is_err());
    }

    #[tokio::test]
    async fn completion_snapshot_correlates_five_properties_and_keeps_command_bounds() {
        let commands: Vec<_> = (0..5).map(|_| command(false)).collect();
        let replies: Vec<_> = (1..=5)
            .flat_map(|id| {
                format!("{{\"request_id\":{id},\"error\":\"success\",\"data\":true}}\n")
                    .into_bytes()
            })
            .collect();
        assert_eq!(
            response_test(&replies, &commands).await.unwrap(),
            vec![json!(true); 5]
        );
        let (client, _server) = tokio::io::duplex(4096);
        let excess: Vec<_> = (0..6).map(|_| command(false)).collect();
        assert_eq!(
            exchange(client, &excess).await.unwrap_err(),
            "Invalid player command count"
        );
    }

    #[tokio::test]
    async fn missing_acknowledgement_times_out() {
        let (client, _server) = tokio::io::duplex(4096);
        assert_eq!(
            exchange(client, &[command(false)]).await.unwrap_err(),
            "Player command timed out"
        );
    }
}
