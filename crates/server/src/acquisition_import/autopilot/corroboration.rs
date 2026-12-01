use super::{Candidate, Requested};
use crate::text::words;

const SHORTEST_UNKNOWN_FEATURE_MINUTES: f64 = 40.0;
const SHORTEST_NAMED_CUT: f64 = 0.7;
const LONGEST_CUT: f64 = 1.6;
const EDITION_MARKERS: [&str; 13] = [
    "director",
    "directors",
    "extended",
    "uncut",
    "unrated",
    "cut",
    "redux",
    "ultimate",
    "imax",
    "criterion",
    "dc",
    "integrale",
    "langfassung",
];

fn phrase(words: &[String]) -> String {
    format!(" {} ", words.join(" "))
}

fn years(words: &[String]) -> Vec<u32> {
    words
        .iter()
        .filter(|word| word.len() == 4 && (word.starts_with("19") || word.starts_with("20")))
        .filter_map(|word| word.parse().ok())
        .collect()
}

fn runtime_fits(runtime: u32, minutes: f64, named: bool, edition: bool) -> bool {
    let runtime = f64::from(runtime);
    let tolerance = (runtime * 0.1).max(8.0_f64.min(runtime * 0.5));
    let ratio = minutes / runtime;
    (minutes - runtime).abs() <= tolerance
        || (named && (SHORTEST_NAMED_CUT..=LONGEST_CUT).contains(&ratio))
        || (edition && ratio > 1.0 && ratio <= LONGEST_CUT)
}

pub(super) fn corroborated(requested: &Requested, file: &Candidate, release: Option<&str>) -> bool {
    let minutes = file.duration / 60.0;
    if requested.runtime.is_none() && minutes > 0.0 && minutes < SHORTEST_UNKNOWN_FEATURE_MINUTES {
        return false;
    }
    let labels = words(&format!("{} {}", release.unwrap_or_default(), file.path));
    let text = phrase(&labels);
    let found = years(&labels);
    let year = requested
        .year
        .filter(|_| !found.is_empty())
        .map(|year| found.iter().any(|found| found.abs_diff(year) <= 1));
    let named = year == Some(true)
        && requested
            .names
            .iter()
            .map(|name| words(name))
            .filter(|name| !name.is_empty())
            .any(|name| text.contains(&phrase(&name)));
    let edition = labels
        .iter()
        .any(|word| EDITION_MARKERS.contains(&word.as_str()));
    let runtime = requested
        .runtime
        .filter(|_| minutes > 0.0)
        .map(|runtime| runtime_fits(runtime, minutes, named, edition));
    year != Some(false) && runtime != Some(false) && (year == Some(true) || runtime == Some(true))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn requested(title: &str, year: Option<u32>, runtime: Option<u32>) -> Requested {
        Requested {
            title: title.into(),
            names: vec![title.into()],
            year,
            runtime,
            ..Requested::default()
        }
    }

    fn file(path: &str, minutes: f64) -> Candidate {
        Candidate {
            path: path.into(),
            size: 12_000_000_000,
            duration: minutes * 60.0,
            embedded_title: None,
            streams: Value::Null,
        }
    }

    #[test]
    fn matching_year_and_runtime_corroborate_the_answer() {
        let movie = file("Alien.Cubed.1992.1080p.mkv", 112.0);
        assert!(corroborated(
            &requested("Alien 3", Some(1992), Some(114)),
            &movie,
            None
        ));
        assert!(corroborated(
            &requested("Alien 3", None, Some(114)),
            &movie,
            None
        ));
        assert!(corroborated(
            &requested("Alien 3", Some(1993), None),
            &movie,
            None
        ));
    }

    #[test]
    fn longer_cuts_corroborate_when_named_as_cut_or_title() {
        let assembly = file("Alien.3.1992.Assembly.Cut.mkv", 145.0);
        assert!(corroborated(
            &requested("Alien 3", Some(1992), Some(114)),
            &assembly,
            None
        ));
        let unexplained = file("Alien.Cubed.1992.mkv", 145.0);
        assert!(!corroborated(
            &requested("Alien 3", Some(1992), Some(114)),
            &unexplained,
            None
        ));
        let super_duper = file("Deadpool.2.2018.Super.Duper.Cut.mkv", 134.0);
        assert!(corroborated(
            &requested("Deadpool 2", Some(2018), Some(120)),
            &super_duper,
            None
        ));
        let integrale = file(
            "leon.the.professional.1994.version.integrale.4k-kc.mkv",
            133.0,
        );
        assert!(corroborated(
            &requested("Léon", Some(1994), Some(111)),
            &integrale,
            None
        ));
    }

    #[test]
    fn files_naming_the_title_and_year_accept_other_cuts() {
        let shorter = file(
            "The.Treacherous.Die.10.000.Konkubinen.2015.GERMAN.DL.1080p.BluRay.x265-FX.mkv",
            103.0,
        );
        assert!(corroborated(
            &requested("The Treacherous", Some(2015), Some(133)),
            &shorter,
            None
        ));
        let mut sevastopol = requested("Battle for Sevastopol", Some(2015), Some(110));
        sevastopol
            .names
            .push("Red Sniper - Die Todesschützin".into());
        let german = file(
            "Red.Sniper.Die.Todesschuetzin.2015.German.AC3.DL.1080p.BluRay.x265-HQX.mkv",
            122.9,
        );
        assert!(corroborated(&sevastopol, &german, None));
        let too_short = file("The.Treacherous.2015.mkv", 60.0);
        assert!(!corroborated(
            &requested("The Treacherous", Some(2015), Some(133)),
            &too_short,
            None
        ));
        let other_title = file("Something.Else.2015.mkv", 103.0);
        assert!(!corroborated(
            &requested("The Treacherous", Some(2015), Some(133)),
            &other_title,
            None
        ));
    }

    #[test]
    fn short_films_corroborate_against_their_own_runtime() {
        let lifted = file("Lifted.2006.1080p.BluRay.DDP.5.1.10bit.H.265-iVy.mkv", 5.04);
        assert!(corroborated(
            &requested("Lifted", Some(2006), Some(5)),
            &lifted,
            None
        ));
        let earth = file("22.vs..Earth.2021.Short.1080p.DSNP.WEB.DL.mkv", 5.6);
        assert!(corroborated(
            &requested("22 vs. Earth", Some(2021), Some(9)),
            &earth,
            None
        ));
        let sample = file("Lifted.2006.sample.mkv", 0.5);
        assert!(!corroborated(
            &requested("Lifted", Some(2006), Some(5)),
            &sample,
            None
        ));
    }

    #[test]
    fn contradicting_years_samples_and_missing_evidence_need_review() {
        let movie = file("Alien.3.2001.mkv", 114.0);
        assert!(!corroborated(
            &requested("Alien 3", Some(1992), Some(114)),
            &movie,
            None
        ));
        let sample = file("Alien.3.1992.sample.mkv", 1.0);
        assert!(!corroborated(
            &requested("Alien 3", Some(1992), Some(114)),
            &sample,
            None
        ));
        let unknown_short = file("Alien.3.1992.mkv", 12.0);
        assert!(!corroborated(
            &requested("Alien 3", Some(1992), None),
            &unknown_short,
            None
        ));
        let unknown = file("movie.mkv", 0.0);
        assert!(!corroborated(
            &requested("Alien 3", None, None),
            &unknown,
            None
        ));
    }

    #[test]
    fn release_names_count_as_evidence() {
        let movie = file("movie.mkv", 0.0);
        assert!(corroborated(
            &requested("Alien 3", Some(1992), Some(114)),
            &movie,
            Some("Alien.3.1992.German.DL.1080p.BluRay")
        ));
    }
}
