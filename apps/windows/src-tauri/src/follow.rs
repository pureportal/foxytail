use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindowBuilder,
    webview::{NewWindowFeatures, NewWindowResponse},
};
use windows::Win32::{
    Foundation::{HWND, POINT},
    UI::WindowsAndMessaging::{GA_ROOT, GetAncestor, WindowFromPoint},
};

const LABEL: &str = "follow";
const ADDRESS: &str = "about:blank#foxytail-follow";
const SIDE: &str = "follow://side";
const COVERED: &str = "follow://covered";

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Placement {
    Below,
    Above,
    Right,
    Left,
}

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
pub struct Layout {
    width: f64,
    height: f64,
    placement: Placement,
    distance: f64,
}

#[derive(Default)]
pub struct Follower {
    layout: Arc<Mutex<Option<Layout>>>,
    task: Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Area {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

pub fn requested(url: &url::Url) -> bool {
    url.as_str() == ADDRESS
}

pub fn open<R: tauri::Runtime>(
    app: &AppHandle<R>,
    url: url::Url,
    features: NewWindowFeatures,
) -> NewWindowResponse<R> {
    if app.get_webview_window(LABEL).is_some() {
        return NewWindowResponse::Deny;
    }
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(url))
        .window_features(features)
        .title("Foxytail")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .focusable(false)
        .build()
        .and_then(|window| window.set_ignore_cursor_events(true).map(|()| window));
    match window {
        Ok(window) => NewWindowResponse::Create { window },
        Err(error) => {
            eprintln!("{error}");
            NewWindowResponse::Deny
        }
    }
}

pub fn close<R: tauri::Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let follower = app.state::<Follower>();
    *follower.layout.lock().map_err(|_| "Follower unavailable")? = None;
    if let Some(task) = follower
        .task
        .lock()
        .map_err(|_| "Follower unavailable")?
        .take()
    {
        task.abort();
    }
    if let Some(window) = app.get_webview_window(LABEL) {
        window.destroy().map_err(|_| "Follower could not close")?;
    }
    Ok(())
}

#[tauri::command]
pub fn follow_pointer(
    app: AppHandle,
    layout: Layout,
    state: State<'_, Follower>,
) -> Result<(), String> {
    if !(40. ..=2400.).contains(&layout.width)
        || !(20. ..=2400.).contains(&layout.height)
        || !(0. ..=400.).contains(&layout.distance)
    {
        return Err("Invalid follower layout".into());
    }
    if app.get_webview_window(LABEL).is_none() {
        return Err("Follower unavailable".into());
    }
    *state.layout.lock().map_err(|_| "Follower unavailable")? = Some(layout);
    let mut task = state.task.lock().map_err(|_| "Follower unavailable")?;
    if task
        .as_ref()
        .is_none_or(|running| running.inner().is_finished())
    {
        *task = Some(tauri::async_runtime::spawn(track(
            app.clone(),
            state.layout.clone(),
        )));
    }
    Ok(())
}

#[tauri::command]
pub fn stop_following(app: AppHandle) -> Result<(), String> {
    close(&app)
}

async fn track(app: AppHandle, layout: Arc<Mutex<Option<Layout>>>) {
    let mut ticks = tokio::time::interval(Duration::from_millis(15));
    ticks.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut placed = None;
    let mut sized = None;
    let mut announced = None;
    let mut covering = None;
    loop {
        ticks.tick().await;
        let Some(window) = app.get_webview_window(LABEL) else {
            return;
        };
        let Some(current) = layout.lock().ok().and_then(|layout| *layout) else {
            return;
        };
        let Ok(cursor) = app.cursor_position() else {
            continue;
        };
        let over_player = pointer_over_player(&app, cursor);
        if covering != Some(over_player) && app.emit_to("main", COVERED, over_player).is_ok() {
            covering = Some(over_player);
        }
        if placed == Some((current, cursor)) {
            continue;
        }
        let Ok(Some(monitor)) = app.monitor_from_point(cursor.x, cursor.y) else {
            continue;
        };
        let scale = monitor.scale_factor();
        let size = (
            (current.width * scale).round(),
            (current.height * scale).round(),
        );
        if sized != Some(size)
            && window
                .set_size(PhysicalSize::new(size.0 as u32, size.1 as u32))
                .is_ok()
        {
            sized = Some(size);
        }
        let work = monitor.work_area();
        let area = Area {
            x: f64::from(work.position.x),
            y: f64::from(work.position.y),
            width: f64::from(work.size.width),
            height: f64::from(work.size.height),
        };
        let ((x, y), side) = place(
            (cursor.x, cursor.y),
            size,
            area,
            current.placement,
            current.distance * scale,
        );
        if window.set_position(PhysicalPosition::new(x, y)).is_err() {
            return;
        }
        if announced != Some((current, side)) && app.emit_to("main", SIDE, side).is_ok() {
            announced = Some((current, side));
        }
        placed = Some((current, cursor));
    }
}

fn pointer_over_player(app: &AppHandle, cursor: PhysicalPosition<f64>) -> bool {
    let Some(handle) = app
        .get_webview_window("main")
        .and_then(|main| main.hwnd().ok())
    else {
        return false;
    };
    let point = POINT {
        x: cursor.x.round() as i32,
        y: cursor.y.round() as i32,
    };
    let under = unsafe { GetAncestor(WindowFromPoint(point), GA_ROOT) };
    !under.is_invalid() && under == HWND(handle.0)
}

fn place(
    cursor: (f64, f64),
    size: (f64, f64),
    area: Area,
    placement: Placement,
    distance: f64,
) -> ((i32, i32), Placement) {
    let (x, y) = cursor;
    let (width, height) = size;
    let below = y + distance;
    let above = y - distance - height;
    let right = x + distance;
    let left = x - distance - width;
    let (left_edge, top_edge) = (area.x, area.y);
    let (right_edge, bottom_edge) = (area.x + area.width, area.y + area.height);
    let fits = match placement {
        Placement::Below => below + height <= bottom_edge,
        Placement::Above => above >= top_edge,
        Placement::Right => right + width <= right_edge,
        Placement::Left => left >= left_edge,
    };
    let side = match (placement, fits) {
        (side, true) => side,
        (Placement::Below, false) => Placement::Above,
        (Placement::Above, false) => Placement::Below,
        (Placement::Right, false) => Placement::Left,
        (Placement::Left, false) => Placement::Right,
    };
    let (target_x, target_y) = match side {
        Placement::Below => (x - width / 2., below),
        Placement::Above => (x - width / 2., above),
        Placement::Right => (right, y - height / 2.),
        Placement::Left => (left, y - height / 2.),
    };
    let clamp = |value: f64, start: f64, end: f64, length: f64| {
        value.min(end - length).max(start).round() as i32
    };
    (
        (
            clamp(target_x, left_edge, right_edge, width),
            clamp(target_y, top_edge, bottom_edge, height),
        ),
        side,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Area = Area {
        x: 0.,
        y: 0.,
        width: 1920.,
        height: 1040.,
    };

    #[test]
    fn follower_sits_beside_the_cursor_without_covering_it() {
        assert_eq!(
            place((800., 400.), (300., 200.), SCREEN, Placement::Below, 20.),
            ((650, 420), Placement::Below)
        );
        assert_eq!(
            place((800., 400.), (300., 200.), SCREEN, Placement::Above, 20.),
            ((650, 180), Placement::Above)
        );
        assert_eq!(
            place((800., 400.), (300., 200.), SCREEN, Placement::Right, 20.),
            ((820, 300), Placement::Right)
        );
        assert_eq!(
            place((800., 400.), (300., 200.), SCREEN, Placement::Left, 20.),
            ((480, 300), Placement::Left)
        );
    }

    #[test]
    fn follower_flips_and_stays_on_the_cursor_screen() {
        assert_eq!(
            place((1900., 1000.), (300., 200.), SCREEN, Placement::Below, 20.),
            ((1620, 780), Placement::Above)
        );
        assert_eq!(
            place((10., 10.), (300., 200.), SCREEN, Placement::Above, 20.),
            ((0, 30), Placement::Below)
        );
        assert_eq!(
            place((1900., 500.), (300., 200.), SCREEN, Placement::Right, 20.),
            ((1580, 400), Placement::Left)
        );
        let second = Area {
            x: 1920.,
            y: -200.,
            width: 2560.,
            height: 1400.,
        };
        assert_eq!(
            place((1930., -190.), (300., 200.), second, Placement::Left, 20.),
            ((1950, -200), Placement::Right)
        );
    }

    #[test]
    fn only_the_follower_address_opens_the_follower() {
        assert!(requested(&url::Url::parse(ADDRESS).unwrap()));
        assert!(!requested(&url::Url::parse("about:blank").unwrap()));
        assert!(!requested(
            &url::Url::parse("https://example.com/#foxytail-follow").unwrap()
        ));
    }
}
