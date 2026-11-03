use crate::api::models::Chapter;
use anyhow::{Result, ensure};
use serde_json::Value;

pub fn inspect(probe: &Value) -> Result<Vec<Chapter>> {
    let Some(chapters) = probe["chapters"].as_array() else {
        return Ok(Vec::new());
    };
    if chapters.is_empty() {
        return Ok(Vec::new());
    }
    ensure!(chapters.len() <= 1000, "Chapter count exceeded");
    let duration: f64 = probe["format"]["duration"]
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("Missing chapter duration"))?
        .parse()?;
    ensure!(
        duration.is_finite() && duration > 0.,
        "Invalid chapter duration"
    );
    let mut result = Vec::with_capacity(chapters.len());
    let mut previous_end = 0.;
    for (index, chapter) in chapters.iter().enumerate() {
        let start: f64 = chapter["start_time"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("Missing chapter start"))?
            .parse()?;
        let end: f64 = chapter["end_time"]
            .as_str()
            .ok_or_else(|| anyhow::anyhow!("Missing chapter end"))?
            .parse()?;
        ensure!(
            start.is_finite()
                && end.is_finite()
                && start >= previous_end
                && end > start
                && end <= duration + 0.05,
            "Invalid chapter range"
        );
        let title = chapter["tags"]["title"]
            .as_str()
            .map(str::trim)
            .filter(|text| !text.is_empty());
        ensure!(
            title.is_none_or(
                |text| text.chars().count() <= 300 && !text.chars().any(char::is_control)
            ),
            "Invalid chapter title"
        );
        result.push(Chapter {
            index: index as u32,
            title: title.map(str::to_owned),
            start,
            end: end.min(duration),
        });
        previous_end = end;
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn chapters_preserve_selected_file_times_and_titles() {
        let result=inspect(&json!({"format":{"duration":"6.0"},"chapters":[{"start_time":"0.000","end_time":"2.5","tags":{"title":"Opening"}},{"start_time":"2.5","end_time":"6.0","tags":{}}]})).unwrap();
        assert_eq!(result[0].title.as_deref(), Some("Opening"));
        assert_eq!(result[1].start, 2.5);
        assert_eq!(result[1].title, None);
    }
    #[test]
    fn invalid_chapter_timelines_and_titles_are_rejected() {
        for (start, end, title) in [
            ("-1", "2", "x"),
            ("NaN", "2", "x"),
            ("2", "1", "x"),
            ("0", "7", "x"),
            ("0", "2", "private\0title"),
        ] {
            assert!(inspect(&json!({"format":{"duration":"6"},"chapters":[{"start_time":start,"end_time":end,"tags":{"title":title}}]})).is_err());
        }
        assert!(inspect(&json!({"format":{"duration":"6"},"chapters":[{"start_time":"0","end_time":"4"},{"start_time":"3","end_time":"6"}]})).is_err());
    }
}
