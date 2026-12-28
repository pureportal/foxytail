use super::fingerprint::Frame;
use std::ops::Range;
use uuid::Uuid;

const TOLERATED_DIFFERENCE: i32 = 11;
const SILENCE_SCORE: i32 = -1;
pub(super) const REQUIRED_AGREEMENT: usize = 2;

pub(super) struct Excerpt {
    pub item: Uuid,
    pub frames: Vec<Frame>,
}

#[derive(Clone, Debug, PartialEq)]
struct Match {
    range: Range<usize>,
    score: i32,
}

pub(super) fn recurring_parts(
    excerpts: &[Excerpt],
    lengths: &Range<usize>,
) -> Vec<Option<Range<usize>>> {
    let mut matches = vec![Vec::new(); excerpts.len()];
    for (left, first) in excerpts.iter().enumerate() {
        for (right, second) in excerpts.iter().enumerate().skip(left + 1) {
            if first.item == second.item {
                continue;
            }
            let (here, there) = strongest_match(&first.frames, &second.frames);
            if lengths.contains(&here.range.len()) {
                matches[left].push(here);
                matches[right].push(there);
            }
        }
    }
    matches
        .iter()
        .map(|matches| agreed_range(matches))
        .collect()
}

fn strongest_match(first: &[Frame], second: &[Frame]) -> (Match, Match) {
    let mut best = (0, 0, 0..0, 0);
    for shift in 1 - first.len() as isize..second.len() as isize {
        let first_start = (-shift).max(0) as usize;
        let second_start = shift.max(0) as usize;
        let (range, score) = strongest_run(&first[first_start..], &second[second_start..]);
        if score > best.3 {
            best = (first_start, second_start, range, score);
        }
    }
    let (first_start, second_start, range, score) = best;
    let placed = |offset: usize| Match {
        range: offset + range.start..offset + range.end,
        score,
    };
    (placed(first_start), placed(second_start))
}

fn strongest_run(first: &[Frame], second: &[Frame]) -> (Range<usize>, i32) {
    let mut best = (0..0, 0);
    let mut start = 0;
    let mut score = 0;
    for (index, (left, right)) in first.iter().zip(second).enumerate() {
        score += if left.silent || right.silent {
            SILENCE_SCORE
        } else {
            TOLERATED_DIFFERENCE - (left.bits ^ right.bits).count_ones() as i32
        };
        if score <= 0 {
            start = index + 1;
            score = 0;
        } else if score > best.1 {
            best = (start..index + 1, score);
        }
    }
    best
}

fn agreed_range(matches: &[Match]) -> Option<Range<usize>> {
    let agreeing: Vec<&Match> = matches
        .iter()
        .map(|candidate| {
            matches
                .iter()
                .filter(|other| overlaps(&candidate.range, &other.range))
                .collect::<Vec<_>>()
        })
        .max_by_key(|group| {
            let score: i32 = group.iter().map(|member| member.score).sum();
            (group.len(), score)
        })?;
    if agreeing.len() < REQUIRED_AGREEMENT {
        return None;
    }
    let mut starts: Vec<usize> = agreeing.iter().map(|member| member.range.start).collect();
    let mut ends: Vec<usize> = agreeing.iter().map(|member| member.range.end).collect();
    starts.sort_unstable();
    ends.sort_unstable();
    Some(starts[starts.len() / 2]..ends[(ends.len() - 1) / 2])
}

fn overlaps(left: &Range<usize>, right: &Range<usize>) -> bool {
    let shared = left
        .end
        .min(right.end)
        .saturating_sub(left.start.max(right.start));
    2 * shared > left.len().max(right.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::segments::fingerprint::{self, FRAMES_PER_SECOND, SAMPLE_RATE};
    use std::f32::consts::TAU;

    fn music(seed: u32, seconds: usize) -> Vec<i16> {
        let mut state = seed;
        let mut next = || {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (state >> 16) as f32 / 65_536.
        };
        (0..seconds * 4)
            .flat_map(|_| {
                let tones: [f32; 4] = std::array::from_fn(|_| 300. + next() * 1_600.);
                (0..SAMPLE_RATE / 4).map(move |sample| {
                    let time = sample as f32 / SAMPLE_RATE as f32;
                    let sum: f32 = tones.iter().map(|tone| (TAU * tone * time).sin()).sum();
                    (sum * 4_000.) as i16
                })
            })
            .collect()
    }

    fn episode(number: u32, before: usize, theme: &[i16], delay: usize) -> Excerpt {
        let mut samples = music(number * 7_919, before);
        samples.extend(vec![0; delay]);
        samples.extend(theme);
        samples.extend(music(number * 104_729, 20));
        Excerpt {
            item: Uuid::from_u128(number.into()),
            frames: fingerprint::frames(&samples),
        }
    }

    fn seconds(range: Option<Range<usize>>) -> Option<(f64, f64)> {
        range.map(|range| {
            (
                range.start as f64 / FRAMES_PER_SECOND,
                range.end as f64 / FRAMES_PER_SECOND,
            )
        })
    }

    #[test]
    fn a_shared_theme_is_found_wherever_it_starts() {
        let theme = music(42, 30);
        let episodes = [
            episode(1, 5, &theme, 0),
            episode(2, 25, &theme, 211),
            episode(3, 14, &theme, 307),
        ];
        let found = recurring_parts(&episodes, &(100..1_500));
        for (range, start) in found.into_iter().zip([5., 25., 14.]) {
            let (from, to) = seconds(range).unwrap();
            assert!((from - start).abs() < 1.5, "{from} instead of {start}");
            assert!((to - start - 30.).abs() < 1.5, "{to} instead of {start}+30");
        }
    }

    #[test]
    fn parts_need_a_plausible_length_and_two_other_episodes() {
        let theme = music(42, 30);
        let mut episodes = vec![
            episode(1, 5, &theme, 0),
            episode(2, 10, &theme, 0),
            episode(3, 5, &[], 0),
        ];
        assert_eq!(
            recurring_parts(&episodes, &(100..1_500)),
            [None, None, None]
        );
        episodes[2] = episode(3, 12, &theme, 0);
        assert_eq!(recurring_parts(&episodes, &(100..200)), [None, None, None]);
    }

    #[test]
    fn differing_matches_agree_on_the_shorter_part() {
        let matches = [(0, 900), (2, 980)].map(|(start, end)| Match {
            range: start..end,
            score: 1,
        });
        assert_eq!(agreed_range(&matches), Some(2..900));
    }

    #[test]
    fn versions_of_one_episode_and_silence_do_not_count() {
        let theme = music(42, 30);
        let versions: Vec<_> = (0..3).map(|_| episode(1, 5, &theme, 0)).collect();
        assert_eq!(
            recurring_parts(&versions, &(100..1_500)),
            [None, None, None]
        );
        let silent = |number| episode(number, 5, &vec![0; 30 * SAMPLE_RATE], 0);
        let silence = [silent(1), silent(2), silent(3)];
        assert_eq!(recurring_parts(&silence, &(100..1_500)), [None, None, None]);
    }
}
