fn validate_export_payload(contents: &str, file_name: &str) -> Result<(), String> {
    if contents.len() > 16384 {
        return Err("Theme is too large. Use a file under 16 KB.".into());
    }
    if file_name.len() > 100
        || !file_name.ends_with(".json")
        || !file_name
            .bytes()
            .all(|character| character.is_ascii_alphanumeric() || b"-_.".contains(&character))
        || !serde_json::from_str::<serde_json::Value>(contents).is_ok_and(|value| value.is_object())
    {
        return Err("Theme export is invalid. Choose a theme and try again.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn export_theme(
    window: tauri::WebviewWindow,
    contents: String,
    file_name: String,
) -> Result<(), String> {
    validate_export_payload(&contents, &file_name)?;
    let Some(file) = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Export theme")
        .add_filter("Foxytail theme", &["json"])
        .set_file_name(file_name)
        .save_file()
        .await
    else {
        return Ok(());
    };
    file.write(contents.as_bytes())
        .await
        .map_err(|_| "Theme could not be saved. Choose another location and try again.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_a_json_export_filename() {
        assert!(validate_export_payload(r#"{"version":1}"#, "midnight.foxytail.json").is_ok());
    }

    #[test]
    fn rejects_paths_and_other_file_types() {
        for name in [
            "../theme.json",
            "C:\\theme.json",
            "theme.js",
            "theme.json:stream",
            "",
        ] {
            assert!(validate_export_payload("{}", name).is_err(), "{name}");
        }
    }

    #[test]
    fn rejects_invalid_json_and_oversized_payloads() {
        for source in ["{", "[]", "null", "\"theme\""] {
            assert!(validate_export_payload(source, "theme.json").is_err());
        }
        assert!(validate_export_payload(&" ".repeat(16385), "theme.json").is_err());
    }
}
