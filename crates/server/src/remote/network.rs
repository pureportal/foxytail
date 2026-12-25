use axum::{
    extract::ConnectInfo,
    http::{Extensions, HeaderMap},
};
use std::net::{IpAddr, SocketAddr};

pub(crate) fn client_address(headers: &HeaderMap, extensions: &Extensions) -> Option<IpAddr> {
    let peer = extensions
        .get::<ConnectInfo<SocketAddr>>()
        .map(|info| info.0.ip().to_canonical());
    if peer.is_some_and(|address| !is_internal(address)) {
        return peer;
    }
    let chain: Vec<IpAddr> = headers
        .get_all("x-forwarded-for")
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(','))
        .filter_map(|value| value.trim().parse::<IpAddr>().ok())
        .map(|address| address.to_canonical())
        .collect();
    chain
        .iter()
        .rfind(|address| !is_internal(**address))
        .or(chain.first())
        .copied()
        .or(peer)
}

fn is_internal(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(address) => {
            address.is_loopback() || address.is_private() || address.is_link_local()
        }
        IpAddr::V6(address) => {
            address.is_loopback() || address.is_unique_local() || address.is_unicast_link_local()
        }
    }
}

pub(super) fn same_network(first: IpAddr, second: IpAddr) -> bool {
    match (first.to_canonical(), second.to_canonical()) {
        (first, second) if first == second => true,
        (IpAddr::V4(first), IpAddr::V4(second)) => {
            first.is_private() && second.is_private() && first.octets()[..3] == second.octets()[..3]
        }
        (IpAddr::V6(first), IpAddr::V6(second)) => first.segments()[..4] == second.segments()[..4],
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn address(value: &str) -> IpAddr {
        value.parse().unwrap()
    }

    #[test]
    fn treats_one_household_as_local() {
        assert!(same_network(
            address("192.168.1.20"),
            address("192.168.1.31")
        ));
        assert!(same_network(address("203.0.113.7"), address("203.0.113.7")));
        assert!(same_network(
            address("::ffff:10.0.0.4"),
            address("10.0.0.9")
        ));
        assert!(same_network(
            address("2001:db8:1:2::10"),
            address("2001:db8:1:2:abcd::1")
        ));
    }

    #[test]
    fn keeps_other_networks_remote() {
        assert!(!same_network(
            address("192.168.1.20"),
            address("192.168.2.20")
        ));
        assert!(!same_network(
            address("203.0.113.7"),
            address("203.0.113.8")
        ));
        assert!(!same_network(
            address("192.168.1.20"),
            address("203.0.113.7")
        ));
        assert!(!same_network(
            address("2001:db8:1:2::10"),
            address("2001:db8:1:3::10")
        ));
    }

    fn resolve(peer: &str, forwarded: Option<&str>) -> Option<IpAddr> {
        let mut headers = HeaderMap::new();
        if let Some(forwarded) = forwarded {
            headers.insert("x-forwarded-for", forwarded.parse().unwrap());
        }
        let mut extensions = Extensions::new();
        extensions.insert(ConnectInfo(SocketAddr::new(address(peer), 9000)));
        client_address(&headers, &extensions)
    }

    #[test]
    fn uses_the_address_added_by_an_internal_proxy() {
        assert_eq!(
            resolve("127.0.0.1", Some("198.51.100.4, 10.0.0.1")),
            Some(address("198.51.100.4"))
        );
        assert_eq!(
            resolve("::ffff:172.18.0.1", Some("192.168.1.30")),
            Some(address("192.168.1.30"))
        );
        assert_eq!(resolve("127.0.0.1", None), Some(address("127.0.0.1")));
    }

    #[test]
    fn ignores_addresses_a_visitor_makes_up() {
        assert_eq!(
            resolve("172.18.0.1", Some("1.1.1.1, 198.51.100.4")),
            Some(address("198.51.100.4"))
        );
        assert_eq!(
            resolve("203.0.113.7", Some("198.51.100.4")),
            Some(address("203.0.113.7"))
        );
    }
}
