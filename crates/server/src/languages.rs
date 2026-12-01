const LANGUAGES: &[(&str, &[&str])] = &[
    ("en", &["en", "eng", "english"]),
    ("de", &["de", "deu", "ger", "german", "deutsch"]),
    (
        "fr",
        &[
            "fr",
            "fra",
            "fre",
            "french",
            "truefrench",
            "vff",
            "vfq",
            "francais",
            "français",
        ],
    ),
    (
        "es",
        &[
            "es",
            "spa",
            "spanish",
            "castellano",
            "latino",
            "espanol",
            "español",
        ],
    ),
    ("it", &["it", "ita", "italian", "italiano"]),
    (
        "pt",
        &[
            "pt",
            "por",
            "portuguese",
            "portugues",
            "português",
            "brazilian",
        ],
    ),
    ("ru", &["ru", "rus", "russian", "русский"]),
    ("ja", &["ja", "jpn", "jp", "japanese", "nihongo", "日本語"]),
    ("ko", &["ko", "kor", "korean", "한국어"]),
    (
        "zh",
        &[
            "zh",
            "chi",
            "zho",
            "cn",
            "yue",
            "cmn",
            "chinese",
            "mandarin",
            "cantonese",
            "中文",
            "普通话",
            "國語",
            "粤语",
        ],
    ),
    (
        "nl",
        &["nl", "nld", "dut", "dutch", "nederlands", "flemish"],
    ),
    ("pl", &["pl", "pol", "polish", "polski"]),
    ("sv", &["sv", "swe", "swedish", "svenska"]),
    ("da", &["da", "dan", "danish", "dansk"]),
    (
        "no",
        &[
            "no",
            "nor",
            "nb",
            "nob",
            "nn",
            "nno",
            "norwegian",
            "norsk",
            "bokmal",
            "bokmål",
        ],
    ),
    ("fi", &["fi", "fin", "finnish", "suomi"]),
    ("tr", &["tr", "tur", "turkish", "turkce", "türkçe"]),
    ("hi", &["hi", "hin", "hindi"]),
    ("ar", &["ar", "ara", "arabic"]),
    ("cs", &["cs", "cze", "ces", "czech", "cestina", "čeština"]),
    ("sk", &["sk", "slk", "slo", "slovak"]),
    ("hu", &["hu", "hun", "hungarian", "magyar"]),
    ("ro", &["ro", "rum", "ron", "romanian"]),
    ("el", &["el", "gre", "ell", "greek"]),
    ("he", &["he", "heb", "iw", "hebrew"]),
    ("fa", &["fa", "per", "fas", "persian", "farsi"]),
    ("uk", &["uk", "ukr", "ukrainian"]),
    ("th", &["th", "tha", "thai"]),
    ("vi", &["vi", "vie", "vietnamese"]),
    ("id", &["id", "ind", "indonesian"]),
    ("ms", &["ms", "msa", "may", "malay"]),
    ("tl", &["tl", "tgl", "fil", "filipino", "tagalog"]),
    ("ta", &["ta", "tam", "tamil"]),
    ("te", &["te", "tel", "telugu"]),
    ("ml", &["ml", "mal", "malayalam"]),
    ("kn", &["kn", "kan", "kannada"]),
    ("bn", &["bn", "ben", "bengali", "bangla"]),
    ("ur", &["ur", "urd", "urdu"]),
    ("hr", &["hr", "hrv", "croatian", "hrvatski"]),
    ("sr", &["sr", "srp", "serbian", "srpski"]),
    ("bs", &["bs", "bos", "bosnian"]),
    ("sl", &["sl", "slv", "slovenian", "slovene"]),
    ("mk", &["mk", "mkd", "mac", "macedonian"]),
    ("bg", &["bg", "bul", "bulgarian"]),
    ("sq", &["sq", "sqi", "alb", "albanian"]),
    ("lt", &["lt", "lit", "lithuanian"]),
    ("lv", &["lv", "lav", "latvian"]),
    ("et", &["et", "est", "estonian"]),
    ("is", &["is", "isl", "ice", "icelandic"]),
    ("ca", &["ca", "cat", "catalan", "català"]),
    ("eu", &["eu", "eus", "baq", "basque"]),
    ("gl", &["gl", "glg", "galician"]),
];

const UNDETERMINED: [&str; 4] = ["und", "mul", "zxx", "mis"];

pub(crate) fn language_code(value: &str) -> Option<&'static str> {
    let value = value.trim().to_lowercase();
    let base = value.split([' ', '(', '-', '_']).next().unwrap_or("");
    LANGUAGES
        .iter()
        .find(|(_, names)| names.contains(&base))
        .map(|(code, _)| *code)
}

pub(crate) fn language_codes(value: &str) -> Vec<String> {
    let mut codes = Vec::new();
    for part in value.split([',', ';', '/', '+']) {
        if let Some(code) = language_code(part)
            && !codes.iter().any(|known| known == code)
        {
            codes.push(code.to_owned());
        }
    }
    codes
}

pub(crate) fn language_tag(value: &str) -> Option<String> {
    if let Some(code) = language_code(value) {
        return Some(code.to_owned());
    }
    let primary = value.trim().split(['-', '_']).next()?.to_ascii_lowercase();
    (matches!(primary.len(), 2 | 3)
        && primary.bytes().all(|byte| byte.is_ascii_lowercase())
        && !UNDETERMINED.contains(&primary.as_str()))
    .then_some(primary)
}

pub(crate) fn named_language(text: &str) -> Option<&'static str> {
    let trimmed = text.trim();
    if trimmed.len() == 3 && trimmed.bytes().all(|byte| byte.is_ascii_alphabetic()) {
        return language_code(trimmed);
    }
    trimmed
        .split(|c: char| !c.is_alphanumeric())
        .filter(|word| !word.is_ascii() || word.len() >= 4)
        .find_map(language_code)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn file_tags_and_provider_codes_share_one_language_code() {
        for (tag, code) in [
            ("nob", "no"),
            ("tha", "th"),
            ("ind", "id"),
            ("mal", "ml"),
            ("rum", "ro"),
            ("per", "fa"),
            ("cn", "zh"),
            ("yue", "zh"),
            ("ger", "de"),
            ("deu", "de"),
            ("de-DE", "de"),
            ("jpn", "ja"),
            ("jp", "ja"),
            ("pt-BR", "pt"),
            ("fil", "tl"),
        ] {
            assert_eq!(language_code(tag), Some(code), "{tag}");
        }
        assert_eq!(language_code("Klingon"), None);
    }

    #[test]
    fn tags_keep_unknown_codes_and_drop_undetermined_ones() {
        assert_eq!(language_tag("German").as_deref(), Some("de"));
        assert_eq!(language_tag("Deutsch").as_deref(), Some("de"));
        assert_eq!(language_tag("kur").as_deref(), Some("kur"));
        assert_eq!(language_tag("und"), None);
        assert_eq!(language_tag(""), None);
        assert_eq!(language_tag("Klingon"), None);
    }

    #[test]
    fn track_titles_name_their_language() {
        assert_eq!(named_language("English (Forced)"), Some("en"));
        assert_eq!(named_language("Deutsch DTS-HD MA 5.1"), Some("de"));
        assert_eq!(named_language("日本語"), Some("ja"));
        assert_eq!(named_language("GER"), Some("de"));
        assert_eq!(named_language("Signs & Songs"), None);
        assert_eq!(named_language("SDH"), None);
        assert_eq!(named_language("HI"), None);
        assert_eq!(named_language("Stereo"), None);
    }
}
