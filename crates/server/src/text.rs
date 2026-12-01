fn transliterated(character: char) -> Option<&'static str> {
    Some(match character {
        'ä' | 'æ' => "ae",
        'ö' | 'œ' => "oe",
        'ü' => "ue",
        'ß' => "ss",
        'à' | 'á' | 'â' | 'ã' | 'å' => "a",
        'ç' => "c",
        'è' | 'é' | 'ê' | 'ë' => "e",
        'ì' | 'í' | 'î' | 'ï' => "i",
        'ñ' => "n",
        'ò' | 'ó' | 'ô' | 'õ' | 'ø' => "o",
        'ù' | 'ú' | 'û' => "u",
        'ý' | 'ÿ' => "y",
        _ => return None,
    })
}

pub(crate) fn words(text: &str) -> Vec<String> {
    let mut plain = String::with_capacity(text.len());
    for character in text.to_lowercase().chars() {
        match transliterated(character) {
            Some(latin) => plain.push_str(latin),
            None => plain.push(character),
        }
    }
    plain
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_owned)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_lowercase_latin_without_punctuation() {
        assert_eq!(
            words("Red Sniper - Die Todesschützin"),
            ["red", "sniper", "die", "todesschuetzin"]
        );
        assert_eq!(
            words("Léon.Version.intégrale"),
            ["leon", "version", "integrale"]
        );
    }
}
