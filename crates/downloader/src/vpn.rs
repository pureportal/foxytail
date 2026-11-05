use std::time::Duration;

pub async fn ready(config: &crate::config::Config) -> bool {
    let Some(address) = config.vpn_health else {
        return true;
    };
    let client = match reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(2))
        .build()
    {
        Ok(client) => client,
        Err(_) => return false,
    };
    client
        .get(format!("http://{address}/"))
        .send()
        .await
        .is_ok_and(|response| response.status().is_success())
}
