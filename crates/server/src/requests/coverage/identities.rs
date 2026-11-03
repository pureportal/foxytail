use crate::metadata::providers::Patch;

pub(crate) struct Identities {
    pub namespaces: Vec<String>,
    pub values: Vec<String>,
}

pub(crate) fn matching(source: &Patch, entities: &[&str]) -> Option<Identities> {
    let mut namespaces = Vec::new();
    let mut values = Vec::new();
    for (namespace, value) in source.external_ids.as_object()? {
        let Some(entity) = value["entity"]
            .as_str()
            .filter(|entity| entities.contains(entity))
        else {
            continue;
        };
        let Some(id) = value["id"].as_str().filter(|id| !id.is_empty()) else {
            continue;
        };
        if namespace.ends_with(&format!(":{entity}")) {
            namespaces.push(namespace.clone());
            values.push(id.to_owned());
        }
    }
    (!namespaces.is_empty()).then_some(Identities { namespaces, values })
}
