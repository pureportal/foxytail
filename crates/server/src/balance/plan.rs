use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = BalanceStrategy)]
pub enum Strategy {
    Percentage,
    FreeSpace,
}

#[derive(Clone, Copy)]
pub struct Goal {
    pub strategy: Strategy,
    pub tolerance_percent: u16,
    pub tolerance_bytes: u64,
}

#[derive(Clone, Copy)]
pub struct Disk {
    pub total: u64,
    pub free: u64,
}

pub struct Folder {
    pub pool: usize,
    pub disk: usize,
}

pub struct Unit {
    pub folder: usize,
    pub name: String,
    pub bytes: u64,
    pub movable: bool,
}

#[derive(Clone, Copy)]
pub struct Limits {
    pub bytes: u64,
    pub moves: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Move {
    pub unit: usize,
    pub destination: usize,
}

struct Fill {
    goal: Goal,
    total: Vec<u64>,
    free: Vec<u64>,
}

impl Fill {
    fn used(&self, disk: usize) -> u64 {
        self.total[disk].saturating_sub(self.free[disk])
    }

    fn spread(&self, source: usize, destination: usize) -> f64 {
        match self.goal.strategy {
            Strategy::Percentage => {
                self.used(source) as f64 / self.total[source] as f64
                    - self.used(destination) as f64 / self.total[destination] as f64
            }
            Strategy::FreeSpace => self.free[destination] as f64 - self.free[source] as f64,
        }
    }

    fn equalizing_bytes(&self, source: usize, destination: usize) -> Option<u64> {
        let exceeded = match self.goal.strategy {
            Strategy::Percentage => {
                self.spread(source, destination) > f64::from(self.goal.tolerance_percent) / 100.0
            }
            Strategy::FreeSpace => {
                self.free[destination] > self.free[source].saturating_add(self.goal.tolerance_bytes)
            }
        };
        if !exceeded {
            return None;
        }
        let bytes = match self.goal.strategy {
            Strategy::Percentage => {
                let (source_total, destination_total) = (
                    u128::from(self.total[source]),
                    u128::from(self.total[destination]),
                );
                let surplus = u128::from(self.used(source)) * destination_total;
                let deficit = u128::from(self.used(destination)) * source_total;
                (surplus.saturating_sub(deficit) / (source_total + destination_total)) as u64
            }
            Strategy::FreeSpace => (self.free[destination] - self.free[source]) / 2,
        };
        (bytes > 0).then_some(bytes)
    }
}

pub fn plan(
    disks: &[Disk],
    folders: &[Folder],
    units: &[Unit],
    goal: Goal,
    limits: Limits,
) -> Vec<Move> {
    let mut fill = Fill {
        goal,
        total: disks.iter().map(|disk| disk.total).collect(),
        free: disks.iter().map(|disk| disk.free.min(disk.total)).collect(),
    };
    let mut destinations: HashMap<(usize, usize), Vec<usize>> = HashMap::new();
    for (index, folder) in folders.iter().enumerate() {
        destinations
            .entry((folder.pool, folder.disk))
            .or_default()
            .push(index);
    }
    let mut pairs = HashSet::new();
    for &(pool, source) in destinations.keys() {
        for &(other_pool, destination) in destinations.keys() {
            if pool == other_pool
                && source != destination
                && fill.total[source] > 0
                && fill.total[destination] > 0
            {
                pairs.insert((source, destination));
            }
        }
    }
    let mut location: Vec<usize> = units.iter().map(|unit| unit.folder).collect();
    let mut settled: Vec<bool> = units.iter().map(|unit| !unit.movable).collect();
    let mut occupied: HashSet<(usize, String)> = units
        .iter()
        .map(|unit| (unit.folder, unit.name.to_lowercase()))
        .collect();
    let mut moves = Vec::new();
    let mut spent = 0u64;
    while moves.len() < limits.moves {
        let mut ranked: Vec<(f64, usize, usize, u64)> = pairs
            .iter()
            .filter_map(|&(source, destination)| {
                fill.equalizing_bytes(source, destination)
                    .map(|bytes| (fill.spread(source, destination), source, destination, bytes))
            })
            .collect();
        ranked.sort_by(|left, right| {
            right
                .0
                .total_cmp(&left.0)
                .then((left.1, left.2).cmp(&(right.1, right.2)))
        });
        let budget = limits.bytes.saturating_sub(spent);
        let chosen = ranked.iter().find_map(|&(_, source, destination, target)| {
            let room = fill.free[destination].saturating_sub(fill.total[destination] / 100);
            let mut fitting: Option<(u64, usize, usize)> = None;
            let mut overshooting: Option<(u64, usize, usize)> = None;
            for (index, unit) in units.iter().enumerate() {
                let folder = &folders[location[index]];
                if settled[index]
                    || folder.disk != source
                    || unit.bytes == 0
                    || unit.bytes > room
                    || unit.bytes > budget
                {
                    continue;
                }
                let name = unit.name.to_lowercase();
                let Some(target_folder) =
                    destinations
                        .get(&(folder.pool, destination))
                        .and_then(|candidates| {
                            candidates
                                .iter()
                                .copied()
                                .find(|candidate| !occupied.contains(&(*candidate, name.clone())))
                        })
                else {
                    continue;
                };
                if unit.bytes <= target {
                    if fitting.is_none_or(|(bytes, _, _)| unit.bytes > bytes) {
                        fitting = Some((unit.bytes, index, target_folder));
                    }
                } else if u128::from(unit.bytes) < 2 * u128::from(target)
                    && overshooting.is_none_or(|(bytes, _, _)| unit.bytes < bytes)
                {
                    overshooting = Some((unit.bytes, index, target_folder));
                }
            }
            fitting
                .or(overshooting)
                .map(|(bytes, unit, folder)| (source, destination, bytes, unit, folder))
        });
        let Some((source, destination, bytes, unit, folder)) = chosen else {
            break;
        };
        let name = units[unit].name.to_lowercase();
        occupied.remove(&(location[unit], name.clone()));
        occupied.insert((folder, name));
        fill.free[source] = fill.free[source]
            .saturating_add(bytes)
            .min(fill.total[source]);
        fill.free[destination] -= bytes;
        location[unit] = folder;
        settled[unit] = true;
        spent += bytes;
        moves.push(Move {
            unit,
            destination: folder,
        });
    }
    moves
}

pub fn targets(disks: &[Disk], folders: &[Folder], strategy: Strategy) -> Vec<Option<f64>> {
    let mut group: Vec<usize> = (0..disks.len()).collect();
    fn root(group: &mut [usize], disk: usize) -> usize {
        let mut current = disk;
        while group[current] != current {
            group[current] = group[group[current]];
            current = group[current];
        }
        current
    }
    let mut pools: HashMap<usize, usize> = HashMap::new();
    for folder in folders {
        if let Some(&first) = pools.get(&folder.pool) {
            let (left, right) = (root(&mut group, first), root(&mut group, folder.disk));
            group[left] = right;
        } else {
            pools.insert(folder.pool, folder.disk);
        }
    }
    let mut members: HashMap<usize, Vec<usize>> = HashMap::new();
    for (disk, capacity) in disks.iter().enumerate() {
        if capacity.total > 0 && folders.iter().any(|folder| folder.disk == disk) {
            let key = root(&mut group, disk);
            members.entry(key).or_default().push(disk);
        }
    }
    let mut targets = vec![None; disks.len()];
    for members in members.values().filter(|members| members.len() > 1) {
        let total: u64 = members.iter().map(|&disk| disks[disk].total).sum();
        let free: u64 = members
            .iter()
            .map(|&disk| disks[disk].free.min(disks[disk].total))
            .sum();
        for &disk in members {
            targets[disk] = Some(match strategy {
                Strategy::Percentage => 1.0 - free as f64 / total as f64,
                Strategy::FreeSpace => (1.0
                    - free as f64 / members.len() as f64 / disks[disk].total as f64)
                    .clamp(0.0, 1.0),
            });
        }
    }
    targets
}

#[cfg(test)]
mod tests {
    use super::*;

    const UNLIMITED: Limits = Limits {
        bytes: u64::MAX,
        moves: 1000,
    };

    fn goal(strategy: Strategy, tolerance_percent: u16, tolerance_bytes: u64) -> Goal {
        Goal {
            strategy,
            tolerance_percent,
            tolerance_bytes,
        }
    }

    fn unit(folder: usize, name: &str, bytes: u64) -> Unit {
        Unit {
            folder,
            name: name.into(),
            bytes,
            movable: true,
        }
    }

    fn apply(disks: &mut [Disk], folders: &[Folder], units: &[Unit], moves: &[Move]) {
        for entry in moves {
            let unit = &units[entry.unit];
            disks[folders[unit.folder].disk].free += unit.bytes;
            disks[folders[entry.destination].disk].free -= unit.bytes;
        }
    }

    fn used(disk: Disk) -> f64 {
        1.0 - disk.free as f64 / disk.total as f64
    }

    #[test]
    fn equal_percentage_moves_titles_until_two_drives_are_within_tolerance() {
        let mut disks = vec![
            Disk {
                total: 1000,
                free: 200,
            },
            Disk {
                total: 1000,
                free: 800,
            },
        ];
        let folders = vec![Folder { pool: 0, disk: 0 }, Folder { pool: 0, disk: 1 }];
        let units: Vec<Unit> = (0..16)
            .map(|index| unit(0, &format!("Movie {index}"), 50))
            .collect();
        let moves = plan(
            &disks,
            &folders,
            &units,
            goal(Strategy::Percentage, 5, 0),
            UNLIMITED,
        );
        assert!(moves.iter().all(|entry| entry.destination == 1));
        apply(&mut disks, &folders, &units, &moves);
        assert!((used(disks[0]) - used(disks[1])).abs() <= 0.05);
        assert_eq!(moves.len(), 6);
    }

    #[test]
    fn shared_drives_relay_movies_and_series_to_their_own_drives() {
        let mut disks = vec![
            Disk {
                total: 1000,
                free: 900,
            },
            Disk {
                total: 1000,
                free: 100,
            },
            Disk {
                total: 1000,
                free: 900,
            },
        ];
        let folders = vec![
            Folder { pool: 0, disk: 0 },
            Folder { pool: 0, disk: 1 },
            Folder { pool: 1, disk: 1 },
            Folder { pool: 1, disk: 2 },
        ];
        let mut units: Vec<Unit> = (0..9)
            .map(|index| unit(1, &format!("Movie {index}"), 50))
            .collect();
        units.extend((0..9).map(|index| unit(2, &format!("Show {index}"), 50)));
        let moves = plan(
            &disks,
            &folders,
            &units,
            goal(Strategy::Percentage, 5, 0),
            UNLIMITED,
        );
        assert!(moves.iter().any(|entry| entry.destination == 0));
        assert!(moves.iter().any(|entry| entry.destination == 3));
        for entry in &moves {
            assert_eq!(
                folders[units[entry.unit].folder].pool,
                folders[entry.destination].pool
            );
        }
        apply(&mut disks, &folders, &units, &moves);
        let fills: Vec<f64> = disks.iter().copied().map(used).collect();
        let spread = fills.iter().cloned().fold(f64::MIN, f64::max)
            - fills.iter().cloned().fold(f64::MAX, f64::min);
        assert!(spread <= 0.1, "{fills:?}");
    }

    #[test]
    fn strategies_target_the_same_percentage_or_the_same_free_space() {
        let disks = [
            Disk {
                total: 1000,
                free: 100,
            },
            Disk {
                total: 4000,
                free: 1000,
            },
        ];
        let folders = vec![Folder { pool: 0, disk: 0 }, Folder { pool: 0, disk: 1 }];
        let units: Vec<Unit> = (0..90)
            .map(|index| unit(0, &format!("Title {index}"), 10))
            .collect();
        let moved = |strategy| -> u64 {
            plan(&disks, &folders, &units, goal(strategy, 1, 10), UNLIMITED)
                .iter()
                .map(|entry| units[entry.unit].bytes)
                .sum()
        };
        assert_eq!(moved(Strategy::Percentage), 120);
        assert_eq!(moved(Strategy::FreeSpace), 450);
        let targets = targets(&disks, &folders, Strategy::Percentage);
        assert!((targets[0].unwrap() - 0.78).abs() < 1e-9);
        assert_eq!(targets[0], targets[1]);
    }

    #[test]
    fn tolerance_locks_limits_and_name_collisions_hold_titles_in_place() {
        let disks = [
            Disk {
                total: 1000,
                free: 470,
            },
            Disk {
                total: 1000,
                free: 500,
            },
        ];
        let folders = vec![Folder { pool: 0, disk: 0 }, Folder { pool: 0, disk: 1 }];
        let units = vec![unit(0, "Small", 10)];
        assert!(
            plan(
                &disks,
                &folders,
                &units,
                goal(Strategy::Percentage, 5, 0),
                UNLIMITED
            )
            .is_empty()
        );
        let disks = [
            Disk {
                total: 1000,
                free: 100,
            },
            Disk {
                total: 1000,
                free: 900,
            },
        ];
        let units = vec![
            Unit {
                movable: false,
                ..unit(0, "Watching", 100)
            },
            unit(0, "Duplicate", 100),
            unit(1, "duplicate", 1),
            unit(0, "Free", 100),
            unit(0, "Also free", 100),
        ];
        let moves = plan(
            &disks,
            &folders,
            &units,
            goal(Strategy::Percentage, 5, 0),
            Limits {
                bytes: 150,
                moves: 10,
            },
        );
        assert_eq!(
            moves,
            vec![Move {
                unit: 3,
                destination: 1
            }]
        );
    }

    #[test]
    fn oversized_titles_move_only_when_they_fit_and_still_reduce_the_gap() {
        let disks = [
            Disk {
                total: 1000,
                free: 0,
            },
            Disk {
                total: 1000,
                free: 400,
            },
        ];
        let folders = vec![Folder { pool: 0, disk: 0 }, Folder { pool: 0, disk: 1 }];
        let units = vec![unit(0, "Huge", 395), unit(0, "Large", 300)];
        let moves = plan(
            &disks,
            &folders,
            &units,
            goal(Strategy::Percentage, 5, 0),
            UNLIMITED,
        );
        assert_eq!(
            moves,
            vec![Move {
                unit: 1,
                destination: 1
            }]
        );
        let folders = vec![Folder { pool: 0, disk: 0 }, Folder { pool: 1, disk: 1 }];
        assert!(
            plan(
                &disks,
                &folders,
                &units,
                goal(Strategy::Percentage, 5, 0),
                UNLIMITED
            )
            .is_empty()
        );
        assert_eq!(
            targets(&disks, &folders, Strategy::Percentage),
            vec![None, None]
        );
    }
}
