package net.foxytail.media

import java.util.Locale

private val bibliographicLanguages =
    mapOf(
        "alb" to "sqi", "arm" to "hye", "baq" to "eus", "bur" to "mya", "chi" to "zho",
        "cze" to "ces", "dut" to "nld", "fre" to "fra", "geo" to "kat", "ger" to "deu",
        "gre" to "ell", "ice" to "isl", "mac" to "mkd", "mao" to "mri", "may" to "msa",
        "per" to "fas", "rum" to "ron", "slo" to "slk", "tib" to "bod", "wel" to "cym",
    )

private val deprecatedLanguages = mapOf("iw" to "he", "in" to "id", "ji" to "yi")

private val twoLetterLanguages by lazy {
    Locale.getISOLanguages().associateBy { Locale.forLanguageTag(it).isO3Language }
}

internal fun languageName(code: String): String {
    val normalized = code.lowercase()
    val terminology = bibliographicLanguages[normalized] ?: normalized
    val name =
        Locale.forLanguageTag(twoLetterLanguages[terminology] ?: terminology)
            .getDisplayLanguage(Locale.ENGLISH)
    return name.takeIf { it.isNotEmpty() && !it.equals(normalized, true) } ?: code
}

internal fun languageTag(code: String?): String {
    val value = code?.trim().orEmpty()
    if (value.isEmpty() || value.equals("und", true)) return ""
    val primary = value.split('-').first().lowercase()
    val terminology = bibliographicLanguages[primary] ?: primary
    val tag = twoLetterLanguages[terminology] ?: terminology
    return deprecatedLanguages[tag] ?: tag
}
