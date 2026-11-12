use serde::Deserialize;
use std::sync::LazyLock;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Group {
    pub label: Option<String>,
    pub titles: Vec<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Order {
    pub key: String,
    pub label: String,
    pub groups: Vec<Group>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Universe {
    pub slug: String,
    pub name: String,
    pub collections: Vec<String>,
    pub orders: Vec<Order>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct CollectionOrders {
    pub id: String,
    pub orders: Vec<Order>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Curated {
    pub universes: Vec<Universe>,
    pub collections: Vec<CollectionOrders>,
}

pub(super) static CURATED: LazyLock<Curated> = LazyLock::new(|| {
    serde_json::from_str(include_str!("curated.json")).expect("curated franchises are valid")
});

impl Universe {
    pub fn titles(&self) -> impl Iterator<Item = &str> {
        self.orders
            .iter()
            .flat_map(|order| &order.groups)
            .flat_map(|group| &group.titles)
            .map(String::as_str)
    }
}

pub(super) fn collection_orders(id: &str) -> &'static [Order] {
    CURATED
        .collections
        .iter()
        .find(|entry| entry.id == id)
        .map_or(&[], |entry| entry.orders.as_slice())
}

pub(super) fn split_key(key: &str) -> Option<(&str, &str)> {
    let (entity, id) = key.split_once(':')?;
    (matches!(entity, "movie" | "tv")
        && !id.is_empty()
        && id.len() <= 10
        && !id.starts_with('0')
        && id.bytes().all(|byte| byte.is_ascii_digit()))
    .then_some((entity, id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    fn check_orders(orders: &[Order]) {
        let mut keys = HashSet::new();
        for order in orders {
            assert!(order.key != "release" && keys.insert(order.key.as_str()));
            let mut seen = HashSet::new();
            for title in order.groups.iter().flat_map(|group| &group.titles) {
                assert!(split_key(title).is_some(), "{title}");
                assert!(seen.insert(title), "{title} repeats in {}", order.key);
            }
        }
    }

    #[test]
    fn curated_orders_reference_unique_provider_titles() {
        let mut slugs = HashSet::new();
        for universe in &CURATED.universes {
            assert!(slugs.insert(universe.slug.as_str()));
            assert!(
                universe
                    .slug
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte == b'-')
            );
            check_orders(&universe.orders);
        }
        let mut collections = HashSet::new();
        for entry in &CURATED.collections {
            assert!(collections.insert(entry.id.as_str()));
            check_orders(&entry.orders);
        }
    }
}
