use std::collections::BTreeSet;

pub(super) struct Candidate {
    pub id: String,
    pub title: String,
    pub original_title: String,
    pub year: Option<i32>,
}

fn normalize(title: &str) -> String {
    title
        .to_lowercase()
        .replace('&', "and")
        .chars()
        .filter(|character| character.is_alphanumeric())
        .collect()
}

pub(super) fn select(title: &str, year: Option<i32>, candidates: &[Candidate]) -> Option<String> {
    let title = normalize(title);
    if title.is_empty() {
        return None;
    }
    let exact = candidates.iter().filter(|candidate| {
        normalize(&candidate.title) == title || normalize(&candidate.original_title) == title
    });
    let matches: BTreeSet<_> = exact
        .filter(|candidate| year.is_none_or(|year| candidate.year == Some(year)))
        .map(|candidate| candidate.id.as_str())
        .collect();
    (matches.len() == 1).then(|| (*matches.first().unwrap()).to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn candidate(id: &str, title: &str, original: &str, year: i32) -> Candidate {
        Candidate {
            id: id.into(),
            title: title.into(),
            original_title: original.into(),
            year: Some(year),
        }
    }

    #[test]
    fn title_year_and_original_titles_match_without_popularity_guessing() {
        let candidates = vec![
            candidate("1", "The Thing", "The Thing", 1982),
            candidate("2", "The Thing", "The Thing", 2011),
        ];
        assert_eq!(
            select("The Thing", Some(1982), &candidates),
            Some("1".into())
        );
        assert_eq!(select("The Thing", None, &candidates), None);
        assert_eq!(select("The Thing", Some(2000), &candidates), None);
        assert_eq!(
            select(
                "Le Fabuleux Destin",
                Some(2001),
                &[candidate("3", "Amelie", "Le Fabuleux Destin", 2001)]
            ),
            Some("3".into())
        );
    }

    #[test]
    fn punctuation_is_ignored_but_similar_titles_and_ambiguous_matches_are_rejected() {
        assert_eq!(
            select("WALL E", Some(2008), &[candidate("1", "WALL-E", "", 2008)]),
            Some("1".into())
        );
        assert_eq!(
            select(
                "Pride & Prejudice",
                Some(2005),
                &[candidate("1", "Pride and Prejudice", "", 2005)]
            ),
            Some("1".into())
        );
        assert_eq!(
            select("Alien", None, &[candidate("1", "Aliens", "", 1986)]),
            None
        );
        assert_eq!(
            select(
                "Movie",
                Some(2020),
                &[
                    candidate("1", "Movie", "", 2020),
                    candidate("2", "Movie", "", 2020)
                ]
            ),
            None
        );
        assert_eq!(select("", None, &[]), None);
    }
}
