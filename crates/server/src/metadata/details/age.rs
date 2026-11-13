use serde_json::Value;

const PREFERRED_REGIONS: [&str; 2] = ["DE", "US"];

fn certifications<'a>(value: &'a Value, movie: bool, region: &str) -> Vec<&'a str> {
    let Some(entry) = value[if movie {
        "release_dates"
    } else {
        "content_ratings"
    }]["results"]
        .as_array()
        .and_then(|results| results.iter().find(|entry| entry["iso_3166_1"] == region))
    else {
        return Vec::new();
    };
    let found: Vec<&str> = if movie {
        let mut dates: Vec<&Value> = entry["release_dates"]
            .as_array()
            .map(|dates| dates.iter().collect())
            .unwrap_or_default();
        dates.sort_by_key(|date| date["type"].as_u64().unwrap_or(u64::MAX));
        dates
            .into_iter()
            .filter_map(|date| date["certification"].as_str())
            .collect()
    } else {
        entry["rating"].as_str().into_iter().collect()
    };
    found
        .into_iter()
        .map(str::trim)
        .filter(|certification| !certification.is_empty())
        .collect()
}

fn regional_age(region: &str, certification: &str) -> Option<u8> {
    match region {
        "DE" => certification
            .trim_start_matches("FSK")
            .trim()
            .parse::<u8>()
            .ok()
            .filter(|age| [0, 6, 12, 16, 18].contains(age)),
        "US" => match certification {
            "G" | "TV-Y" | "TV-G" => Some(0),
            "PG" => Some(6),
            "TV-Y7" | "TV-Y7-FV" => Some(7),
            "TV-PG" => Some(10),
            "PG-13" => Some(13),
            "TV-14" => Some(14),
            "R" | "TV-MA" => Some(17),
            "NC-17" => Some(18),
            _ => None,
        },
        _ => None,
    }
}

pub(super) fn minimum_age(value: &Value, movie: bool) -> Option<u8> {
    PREFERRED_REGIONS.into_iter().find_map(|region| {
        certifications(value, movie, region)
            .into_iter()
            .find_map(|certification| regional_age(region, certification))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn german_ratings_win_over_american_ones() {
        let value = json!({"release_dates": {"results": [
            {"iso_3166_1": "US", "release_dates": [{"certification": "PG-13", "type": 3}]},
            {"iso_3166_1": "DE", "release_dates": [{"certification": "", "type": 1}, {"certification": "12", "type": 3}]}
        ]}});
        assert_eq!(minimum_age(&value, true), Some(12));
    }

    #[test]
    fn american_ratings_fill_in_when_no_german_rating_exists() {
        let movie = json!({"release_dates": {"results": [
            {"iso_3166_1": "US", "release_dates": [{"certification": "R", "type": 3}]}
        ]}});
        assert_eq!(minimum_age(&movie, true), Some(17));
        let series =
            json!({"content_ratings": {"results": [{"iso_3166_1": "US", "rating": "TV-Y7"}]}});
        assert_eq!(minimum_age(&series, false), Some(7));
    }

    #[test]
    fn unknown_ratings_stay_unknown() {
        let value = json!({"content_ratings": {"results": [{"iso_3166_1": "FR", "rating": "10"}, {"iso_3166_1": "US", "rating": "NR"}]}});
        assert_eq!(minimum_age(&value, false), None);
    }
}
