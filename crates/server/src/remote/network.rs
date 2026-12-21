use axum::{
    extract::ConnectInfo,
    http::{Extensions, HeaderMap},
};
use std::net::{IpAddr, SocketAddr};

pub(crate) fn client_address(headers: &HeaderMap, extensions: &Extensions) -> Option<IpAddr> {
    ["x-forwarded-for", "x-real-ip"]
        .into_iter()
        .find_map(|name| {
            headers
                .get(name)?
                .to_str()
                .ok()?
                .split(',')
                .next()?
                .trim()
                .parse()
                .ok()
        })
        .or_else(|| {
            extensions
                .get::<ConnectInfo<SocketAddr>>()
                .map(|info| info.0.ip())
        })
        .map(|address: IpAddr| address.to_canonical())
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

    #[test]
    fn prefers_forwarded_client_address() {
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-for", "198.51.100.4, 10.0.0.1".parse().unwrap());
        let mut extensions = Extensions::new();
        extensions.insert(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 9000))));
        assert_eq!(
            client_address(&headers, &extensions),
            Some(address("198.51.100.4"))
        );
        assert_eq!(
            client_address(&HeaderMap::new(), &extensions),
            Some(address("127.0.0.1"))
        );
    }
}
