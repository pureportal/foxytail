use super::{
    identity::Verdict,
    models::{IndexedRelease, ReleaseAssessment, ReleaseCoverage, ReleasePolicy},
    policy,
    quality::{self, PackFit},
    release_name::{self, ReleaseTraits},
    request_identity,
};
use crate::{
    metadata::providers::Patch,
    requests::{coverage::EpisodeState, scope::RequestScope},
};

pub(crate) struct Subject<'a> {
    pub policy: &'a ReleasePolicy,
    pub categories: &'a [u32],
    pub kind: &'a str,
    pub source: Option<&'a Patch>,
    pub scope: &'a RequestScope,
    pub episodes: &'a [EpisodeState],
    pub languages: &'a [String],
}

pub(crate) fn covers(
    release: &IndexedRelease,
    traits: &ReleaseTraits,
    season: u32,
    episode: u32,
) -> bool {
    if traits.episodes.len() > 1 {
        return traits.season == Some(season) && traits.episodes.contains(&episode);
    }
    if let Some(found) = release.episode {
        return release.season == Some(season) && found == episode;
    }
    if traits.last_season.is_some() || traits.complete_series {
        return traits.covers_season(season);
    }
    release.season.is_none_or(|known| known == season)
}

fn coverage(
    release: &IndexedRelease,
    traits: &ReleaseTraits,
    episodes: &[EpisodeState],
) -> ReleaseCoverage {
    let covered = episodes
        .iter()
        .filter(|episode| covers(release, traits, episode.season, episode.episode));
    let mut result = ReleaseCoverage::default();
    for episode in covered {
        result.episodes += 1;
        if episode.wanted() {
            result.missing += 1;
        }
    }
    result
}

fn pack_fit(subject: &Subject<'_>, traits: &ReleaseTraits, covered: &ReleaseCoverage) -> PackFit {
    if !matches!(subject.kind, "series" | "anime") {
        return PackFit::NotApplicable;
    }
    if matches!(subject.scope, RequestScope::Episode { .. }) {
        return PackFit::Oversized;
    }
    let wanted = subject.episodes.iter().filter(|e| e.wanted()).count();
    let single_missing = !subject.episodes.is_empty() && wanted <= 1;
    let pack_for_one = traits.is_pack() && !subject.episodes.is_empty() && covered.missing <= 1;
    if single_missing || pack_for_one {
        PackFit::Oversized
    } else {
        PackFit::Wanted
    }
}

fn runtime_covered(
    subject: &Subject<'_>,
    traits: &ReleaseTraits,
    covered: &ReleaseCoverage,
) -> Option<u32> {
    let runtime = subject.source?.fields["runtime"].as_u64()? as u32;
    if !matches!(subject.kind, "series" | "anime") {
        return Some(runtime);
    }
    let episodes = if traits.is_pack() {
        covered.episodes
    } else {
        traits.episodes.len().max(1) as u32
    };
    (episodes > 0).then(|| runtime.saturating_mul(episodes))
}

fn absolute_numbering(
    release: &IndexedRelease,
    traits: &mut ReleaseTraits,
    episodes: &[EpisodeState],
) {
    if release.season.is_some() || traits.season.is_some() || !traits.episodes.is_empty() {
        return;
    }
    let Some(absolute) = release_name::absolute(&release.title) else {
        return;
    };
    traits.title = absolute.title;
    let seasonal: Vec<&EpisodeState> = episodes.iter().filter(|e| e.season > 0).collect();
    let Some(mapped) = absolute
        .episodes
        .iter()
        .map(|number| seasonal.get(number.checked_sub(1)? as usize).copied())
        .collect::<Option<Vec<_>>>()
    else {
        return;
    };
    if let Some(first) = mapped.first()
        && mapped.iter().all(|episode| episode.season == first.season)
    {
        traits.season = Some(first.season);
        traits.episodes = mapped.iter().map(|episode| episode.episode).collect();
    }
}

pub(crate) fn evaluate(
    release: &mut IndexedRelease,
    subject: &Subject<'_>,
    verdict: Option<Verdict>,
) -> ReleaseAssessment {
    let original_language = subject
        .source
        .and_then(|source| source.fields["original_language"].as_str())
        .and_then(crate::languages::language_code);
    let mut assessment = policy::assess(
        release,
        subject.policy,
        subject.categories,
        original_language,
    );
    let television = matches!(subject.kind, "series" | "anime");
    if subject.kind == "anime" {
        absolute_numbering(release, &mut assessment.traits, subject.episodes);
    }
    if matches!(subject.kind, "movie" | "series" | "anime") {
        release.season = release.season.or(assessment.traits.season);
        if assessment.traits.is_pack() {
            release.episode = None;
        } else if assessment.traits.episodes.len() == 1 {
            release.episode = assessment.traits.episodes.first().copied();
        }
        let traits = assessment.traits.clone();
        let covered = coverage(release, &traits, subject.episodes);
        quality::apply(
            &mut assessment,
            release,
            &quality::Context {
                policy: subject.policy,
                original_language,
                runtime_minutes: runtime_covered(subject, &traits, &covered),
                title_year: subject
                    .source
                    .and_then(|source| source.fields["year"].as_u64()),
                pack_fit: pack_fit(subject, &traits, &covered),
            },
        );
        if television
            && !subject.episodes.is_empty()
            && (traits.is_pack() || traits.episodes.len() > 1)
        {
            assessment.coverage = Some(covered);
        }
    }
    if crate::books::is_book_kind(subject.kind) {
        crate::books::release::assess(
            &mut assessment,
            release,
            subject.source,
            subject.kind,
            subject.languages,
            verdict,
        );
    } else {
        request_identity::assess(
            &mut assessment,
            release,
            subject.source,
            subject.scope,
            verdict,
        );
    }
    if let Some(verdict) = verdict {
        request_identity::settle(&mut assessment, verdict);
    }
    assessment
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        integrations::indexer::release_name::parse,
        wanted::models::{ReleaseFeature, ReleasePreferences},
    };
    use serde_json::json;

    fn release(title: &str, gigabytes: f64) -> IndexedRelease {
        IndexedRelease {
            title: title.into(),
            size: (gigabytes * 1_000_000_000.0) as u64,
            published_at: None,
            categories: vec![5040],
            passworded: false,
            inner_archive: false,
            language: None,
            release_group: None,
            imdb_id: None,
            tmdb_id: None,
            season: None,
            episode: None,
            subtitles: None,
        }
    }

    fn state(season: u32, episode: u32, available: bool) -> EpisodeState {
        EpisodeState {
            season,
            episode,
            available,
            released: true,
        }
    }

    fn source() -> Patch {
        serde_json::from_value(json!({
            "provider":"tmdb",
            "reference":{"entity":"tv","id":"1","locale":"en-US"},
            "fields":{"title":"Show Name","year":2020,"runtime":45,"original_language":"en"},
            "external_ids":{},
            "aliases":[],
            "fetched_at":"2026-01-01T00:00:00Z",
            "attribution":"TMDB"
        }))
        .unwrap()
    }

    fn judge(
        title: &str,
        gigabytes: f64,
        policy: &ReleasePolicy,
        scope: &RequestScope,
        episodes: &[EpisodeState],
    ) -> (IndexedRelease, ReleaseAssessment) {
        let mut item = release(title, gigabytes);
        let source = source();
        let assessment = evaluate(
            &mut item,
            &Subject {
                policy,
                categories: &[5040],
                kind: "series",
                source: Some(&source),
                scope,
                episodes,
                languages: &[],
            },
            None,
        );
        (item, assessment)
    }

    fn season_one(available: &[u32]) -> Vec<EpisodeState> {
        (1..=10)
            .map(|episode| state(1, episode, available.contains(&episode)))
            .collect()
    }

    #[test]
    fn coverage_understands_every_release_shape() {
        let check = |title: &str, season: u32, episode: u32| {
            let mut item = release(title, 1.0);
            let traits = parse(title);
            item.season = traits.season;
            if traits.episodes.len() == 1 {
                item.episode = traits.episodes.first().copied();
            }
            covers(&item, &traits, season, episode)
        };
        assert!(check("Show.S01E03.1080p.WEB-DL.x264-G", 1, 3));
        assert!(!check("Show.S01E03.1080p.WEB-DL.x264-G", 1, 4));
        assert!(check("Show.S01E03E04.1080p.WEB-DL.x264-G", 1, 4));
        assert!(!check("Show.S01E03E04.1080p.WEB-DL.x264-G", 1, 5));
        assert!(check("Show.S01.1080p.WEB-DL.x264-G", 1, 7));
        assert!(!check("Show.S01.1080p.WEB-DL.x264-G", 2, 7));
        assert!(check("Show.S01-S03.1080p.WEB-DL.x264-G", 2, 7));
        assert!(!check("Show.S01-S03.1080p.WEB-DL.x264-G", 4, 7));
        assert!(check("Show.Complete.Series.1080p.WEB-DL.x264-G", 9, 7));
    }

    #[test]
    fn season_pack_passes_identity_reports_coverage_and_is_sized_per_episode() {
        let policy = ReleasePolicy {
            resolution: Some(1080),
            fallback_resolution: Some(720),
            ..Default::default()
        };
        let scope = RequestScope::Season { season: 1 };
        let (item, pack) = judge(
            "Show.Name.S01.1080p.WEB-DL.DDP5.1.H.265-GRP",
            15.0,
            &policy,
            &scope,
            &season_one(&[]),
        );
        assert!(pack.eligible, "{:?}", pack.reasons);
        assert!(!pack.review_required, "{:?}", pack.reasons);
        assert_eq!(item.season, Some(1));
        assert_eq!(
            pack.coverage,
            Some(ReleaseCoverage {
                episodes: 10,
                missing: 10
            })
        );
        let code = |assessment: &ReleaseAssessment, wanted: &str| {
            assessment.breakdown.iter().any(|line| line.code == wanted)
        };
        assert!(code(&pack, "season_pack"));
        assert!(code(&pack, "bitrate_healthy"), "{:?}", pack.breakdown);
        let starved = judge(
            "Show.Name.S01.1080p.WEB-DL.DDP5.1.H.265-GRP",
            1.0,
            &policy,
            &scope,
            &season_one(&[]),
        )
        .1;
        assert!(starved.eligible);
        assert!(code(&starved, "bitrate_starved"), "{:?}", starved.breakdown);
    }

    #[test]
    fn multi_season_and_complete_packs_match_a_wanted_season_without_review() {
        let policy = ReleasePolicy::default();
        let scope = RequestScope::Season { season: 2 };
        let episodes: Vec<_> = (1..=8).map(|episode| state(2, episode, false)).collect();
        for title in [
            "Show.Name.S01-S03.1080p.WEB-DL.x265-GRP",
            "Show.Name.Complete.Series.1080p.WEB-DL.x265-GRP",
            "Show.Name.Season.2.1080p.WEB-DL.x265-GRP",
        ] {
            let (_, judged) = judge(title, 20.0, &policy, &scope, &episodes);
            assert!(judged.eligible, "{title} {:?}", judged.reasons);
            assert!(!judged.review_required, "{title} {:?}", judged.reasons);
            assert_eq!(judged.coverage.unwrap().missing, 8, "{title}");
        }
        let (_, wrong) = judge(
            "Show.Name.S03-S05.1080p.WEB-DL.x265-GRP",
            20.0,
            &policy,
            &scope,
            &episodes,
        );
        assert!(!wrong.eligible);
        assert!(wrong.reasons.contains(&"season_mismatch".to_owned()));
    }

    #[test]
    fn indexer_episode_numbers_never_turn_a_pack_into_one_episode() {
        let policy = ReleasePolicy::default();
        let scope = RequestScope::Season { season: 2 };
        let episodes: Vec<_> = (1..=12).map(|episode| state(2, episode, false)).collect();
        let title = "Show.Name.S02.1080p.BluRay.x265-GRP";
        let mut item = release(title, 12.0);
        item.season = Some(2);
        item.episode = Some(0);
        let source = source();
        let judged = evaluate(
            &mut item,
            &Subject {
                policy: &policy,
                categories: &[5040],
                kind: "series",
                source: Some(&source),
                scope: &scope,
                episodes: &episodes,
                languages: &[],
            },
            None,
        );
        assert_eq!(item.episode, None);
        assert!(judged.eligible, "{:?}", judged.reasons);
        assert_eq!(judged.coverage.unwrap().missing, 12);
    }

    #[test]
    fn german_packs_rank_by_language_and_format() {
        let policy = ReleasePolicy {
            resolution: Some(1080),
            fallback_resolution: Some(720),
            language: Some("de".into()),
            ..Default::default()
        };
        let scope = RequestScope::Season { season: 1 };
        let episodes: Vec<_> = (1..=5).map(|episode| state(1, episode, false)).collect();
        let results = [
            (
                "Saltmarsh.S01.2160p.UHD.BluRay.DTS-HD.MA.5.1.DoVi.HDR10.x265-GR0UP",
                108.5,
            ),
            ("Saltmarsh.S01.2019.HMAX.MULTI.DDP5.1.H.264-GRPWEB", 16.8),
            ("Saltmarsh.S01.GERMAN.EAC3.DL.1080p.BluRay.x265-GRP", 19.8),
            ("Saltmarsh.S01.German.DL.2160p.HDR.UHD.BDRip.AV1-GRP", 30.8),
            ("Saltmarsh.S01.German.DL.1080p.HDR.UHD.BDRip.AV1-GRP", 17.8),
            (
                "Saltmarsh.S01.1080p.MAX.WEB-DL.DD+.5.1.x.264-SampleTeamHD",
                15.7,
            ),
            (
                "Saltmarsh.S01.Hybrid.1080p.BluRay.REMUX.AVC.DTS-HD.MA.5.1-GRP",
                80.6,
            ),
            ("Saltmarsh HBO S01 E05", 7.2),
        ];
        let source = serde_json::from_value::<Patch>(json!({
            "provider":"tmdb",
            "reference":{"entity":"tv","id":"1000003","locale":"en-US"},
            "fields":{"title":"Saltmarsh","year":2019,"runtime":65,"original_language":"en"},
            "external_ids":{},
            "fetched_at":"2026-01-01T00:00:00Z",
            "attribution":"TMDB"
        }))
        .unwrap();
        let rank = |policy: &ReleasePolicy| {
            let mut ranked: Vec<(String, i32)> = results
                .iter()
                .filter_map(|(title, size)| {
                    let mut item = release(title, *size);
                    let judged = evaluate(
                        &mut item,
                        &Subject {
                            policy,
                            categories: &[5040],
                            kind: "series",
                            source: Some(&source),
                            scope: &scope,
                            episodes: &episodes,
                            languages: &[],
                        },
                        None,
                    );
                    judged.eligible.then(|| ((*title).to_owned(), judged.score))
                })
                .collect();
            ranked.sort_by_key(|(_, score)| std::cmp::Reverse(*score));
            ranked
        };
        let ranked = rank(&policy);
        assert_eq!(
            ranked.first().map(|(title, _)| title.as_str()),
            Some("Saltmarsh.S01.German.DL.1080p.HDR.UHD.BDRip.AV1-GRP"),
            "{ranked:?}"
        );
        assert!(!ranked.iter().any(|(title, _)| title.contains("2160p")));
        assert!(
            !ranked
                .iter()
                .any(|(title, _)| title.contains("SampleTeamHD"))
        );
        let without_hdr = ReleasePolicy {
            preferences: ReleasePreferences::only(&[
                ReleaseFeature::OriginalAudio,
                ReleaseFeature::SurroundSound,
                ReleaseFeature::Bluray,
                ReleaseFeature::Hevc,
            ]),
            ..policy.clone()
        };
        assert_eq!(
            rank(&without_hdr).first().map(|(title, _)| title.as_str()),
            Some("Saltmarsh.S01.GERMAN.EAC3.DL.1080p.BluRay.x265-GRP")
        );
    }

    #[test]
    fn a_pack_for_one_missing_episode_is_penalised() {
        let policy = ReleasePolicy::default();
        let scope = RequestScope::Season { season: 1 };
        let owned: Vec<u32> = (1..=9).collect();
        let (_, judged) = judge(
            "Show.Name.S01.1080p.WEB-DL.x265-GRP",
            15.0,
            &policy,
            &scope,
            &season_one(&owned),
        );
        assert!(
            judged
                .breakdown
                .iter()
                .any(|line| line.code == "season_pack_oversized")
        );
        assert_eq!(judged.coverage.unwrap().missing, 1);
    }

    #[test]
    fn wanting_season_packs_raises_packs_above_single_episodes() {
        let scope = RequestScope::Season { season: 1 };
        let episodes = season_one(&[]);
        let pack = "Show.Name.S01.1080p.WEB-DL.x265-GRP";
        let plain = ReleasePolicy {
            preferences: ReleasePreferences::only(&[]),
            ..Default::default()
        };
        let liked = ReleasePolicy {
            preferences: ReleasePreferences::only(&[ReleaseFeature::SeasonPacks]),
            ..Default::default()
        };
        let base = judge(pack, 15.0, &plain, &scope, &episodes).1;
        let raised = judge(pack, 15.0, &liked, &scope, &episodes).1;
        assert!(base.eligible && raised.eligible);
        assert_eq!(raised.score, base.score + 200);
    }

    #[test]
    fn preferences_flow_through_the_whole_pipeline() {
        let scope = RequestScope::Title;
        let title = "Show.Name.S01E01.1080p.WEB-DL.DDP5.1.H.265-GRP";
        let base = ReleasePolicy {
            preferences: ReleasePreferences::only(&[]),
            ..Default::default()
        };
        let plain = judge(title, 1.5, &base, &scope, &[]).1;
        let boosted = ReleasePolicy {
            preferences: ReleasePreferences::only(&[ReleaseFeature::Hevc]),
            ..Default::default()
        };
        let raised = judge(title, 1.5, &boosted, &scope, &[]).1;
        assert_eq!(raised.score, plain.score + 200);
    }

    #[test]
    fn an_adult_parody_dvdrip_is_rejected_only_for_its_quality() {
        let source: Patch = serde_json::from_value(json!({
            "provider":"tmdb",
            "reference":{"entity":"movie","id":"1000005","locale":"en-US"},
            "fields":{"title":"Midnight Garden: A Hardcore Parody","year":2011,"runtime":129},
            "external_ids":{},
            "aliases":[],
            "fetched_at":"2026-01-01T00:00:00Z",
            "attribution":"TMDB"
        }))
        .unwrap();
        let policy = ReleasePolicy {
            resolution: Some(1080),
            fallback_resolution: Some(720),
            ..Default::default()
        };
        let mut item = release("Midnight.Garden.A.Hardcore.Parody.XXX.DVDRip.XviD-GRP", 1.7);
        item.categories = vec![6040];
        let judged = evaluate(
            &mut item,
            &Subject {
                policy: &policy,
                categories: &[6000, 6040],
                kind: "movie",
                source: Some(&source),
                scope: &RequestScope::Title,
                episodes: &[],
                languages: &[],
            },
            None,
        );
        assert!(!judged.eligible);
        assert!(
            judged
                .reasons
                .contains(&"below_fallback_resolution".to_owned())
        );
        for identity in [
            "title_mismatch",
            "year_mismatch",
            "provider_identity_mismatch",
        ] {
            assert!(
                !judged.reasons.contains(&identity.to_owned()),
                "{:?}",
                judged.reasons
            );
        }
    }

    #[test]
    fn anime_absolute_numbers_map_to_requested_episodes() {
        let source: Patch = serde_json::from_value(json!({
            "provider":"tmdb",
            "reference":{"entity":"tv","id":"1000006","locale":"en-US"},
            "fields":{"title":"Hana Kage","original_title":"花影","year":2009},
            "external_ids":{},
            "aliases":["Hana Kage","花影","Flower Shadow"],
            "fetched_at":"2026-01-01T00:00:00Z",
            "attribution":"TMDB"
        }))
        .unwrap();
        let policy = ReleasePolicy::default();
        let episodes = [state(1, 1, false), state(1, 2, false), state(2, 1, false)];
        let assess = |title: &str| {
            let mut item = release(title, 0.5);
            item.categories = vec![6030];
            let assessment = evaluate(
                &mut item,
                &Subject {
                    policy: &policy,
                    categories: &[6000, 6030],
                    kind: "anime",
                    source: Some(&source),
                    scope: &RequestScope::Title,
                    episodes: &episodes,
                    languages: &[],
                },
                None,
            );
            (
                item.season,
                item.episode,
                assessment.eligible,
                assessment.review_required,
            )
        };
        assert_eq!(
            assess("[Hentai] Hana Kage - 01 [1080p]"),
            (Some(1), Some(1), true, false)
        );
        assert_eq!(
            assess("Hana Kage - 03 [1080p]"),
            (Some(2), Some(1), true, false)
        );
        assert_eq!(
            assess("Hana.Kage.Ep.02.1080p"),
            (Some(1), Some(2), true, false)
        );
        let (season, episode, _, review) = assess("Hana Kage - 09 [1080p]");
        assert_eq!((season, episode, review), (None, None, true));
        assert!(!assess("Hana Kage 2 Revenge - 01 [1080p]").2);
    }
}
