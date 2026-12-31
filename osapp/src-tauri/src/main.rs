//! ERP X for Mac and Windows: the web app from ../fe in a native window. The web app keeps offline
//! data, theme and language itself; bridge.js and these files add what a browser would have done.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(target_os = "macos")]
mod menu;
mod pages;
mod print;
mod server;

use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, RwLock};

use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Manager, State, Theme, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

/// The app window's label. Other windows only show pages to print.
pub const MAIN: &str = "main";

pub struct Desktop {
    pub client: reqwest::Client,
    settings_file: PathBuf,
    server_url: RwLock<String>,
    language: RwLock<String>,
}

impl Desktop {
    fn load(settings_file: PathBuf) -> Self {
        let saved = fs::read(&settings_file)
            .ok()
            .and_then(|text| serde_json::from_slice::<serde_json::Value>(&text).ok())
            .and_then(|settings| server::normalize_url(settings["serverUrl"].as_str()?));
        Self {
            client: server::client(),
            settings_file,
            server_url: RwLock::new(saved.unwrap_or_else(|| server::DEFAULT_URL.into())),
            language: RwLock::new("en".into()),
        }
    }

    pub fn server_url(&self) -> String {
        self.server_url.read().unwrap().clone()
    }

    pub fn hindi(&self) -> bool {
        *self.language.read().unwrap() == "hi"
    }
}

#[tauri::command]
async fn set_server_url(window: WebviewWindow, desktop: State<'_, Desktop>, url: String) -> Result<&'static str, String> {
    if window.label() != MAIN {
        return Err("not allowed".into());
    }
    let Some(url) = server::normalize_url(&url) else { return Ok("invalid") };
    if !server::answers(&desktop.client, &url).await {
        return Ok("unreachable");
    }
    if let Some(folder) = desktop.settings_file.parent() {
        fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }
    let settings = serde_json::json!({ "serverUrl": url }).to_string();
    fs::write(&desktop.settings_file, settings).map_err(|e| e.to_string())?;
    *desktop.server_url.write().unwrap() = url;
    Ok("saved")
}

/// Title bars, menus and scroll bars follow the theme chosen in the app.
#[tauri::command]
fn set_theme(app: AppHandle, theme: &str) {
    app.set_theme(match theme {
        "light" => Some(Theme::Light),
        "dark" => Some(Theme::Dark),
        _ => None, // the same as the computer
    });
}

#[tauri::command]
fn set_language(app: AppHandle, desktop: State<'_, Desktop>, language: String) -> tauri::Result<()> {
    *desktop.language.write().unwrap() = language;
    #[cfg(target_os = "macos")]
    app.set_menu(menu::build(&app, desktop.hindi())?)?;
    #[cfg(not(target_os = "macos"))]
    let _ = app;
    Ok(())
}

fn open_in_browser(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "https" | "http" | "mailto") {
        let _ = app.opener().open_url(url.as_str(), None::<&str>);
    }
}

fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn open_main(app: &AppHandle) -> tauri::Result<()> {
    let home: Url = if tauri::is_dev() {
        app.config().build.dev_url.clone().expect("devUrl is set")
    } else {
        format!("{}://localhost/", pages::SCHEME).parse().expect("a valid address")
    };
    let url = if tauri::is_dev() { WebviewUrl::External(home) } else { WebviewUrl::CustomProtocol(home) };
    let bridge = include_str!("bridge.js")
        .replace("__IS_MAC__", if cfg!(target_os = "macos") { "true" } else { "false" })
        .replace("__SERVER_URL__", &serde_json::to_string(&app.state::<Desktop>().server_url())?);

    let (navigating, opening) = (app.clone(), app.clone());
    let downloads = Mutex::new(HashMap::<Url, PathBuf>::new());
    let window = WebviewWindowBuilder::new(app, MAIN, url)
        .title("ERP X")
        .inner_size(1280.0, 800.0)
        .min_inner_size(900.0, 600.0)
        .visible(false) // until the page has loaded
        .background_throttling(BackgroundThrottlingPolicy::Disabled) // keeps syncing while minimised
        .zoom_hotkeys_enabled(true)
        .initialization_script(bridge)
        .on_page_load(|window, load| {
            if load.event() == PageLoadEvent::Finished && !window.is_visible().unwrap_or(true) {
                let _ = window.show();
            }
        })
        .on_navigation(move |url| {
            let own = url.host_str() == Some("localhost") && (url.scheme() == pages::SCHEME || tauri::is_dev())
                || url.host_str() == Some("erp.localhost") // the same page on Windows
                || matches!(url.scheme(), "blob" | "about");
            if !own {
                open_in_browser(&navigating, url);
            }
            own
        })
        .on_new_window(move |url, _| {
            open_in_browser(&opening, &url);
            NewWindowResponse::Deny
        })
        // Files go to Downloads, and are shown there: a native window has no list of downloads
        .on_download(move |webview, event| {
            match event {
                DownloadEvent::Requested { url, destination } => {
                    downloads.lock().unwrap().insert(url, destination.clone());
                }
                DownloadEvent::Finished { url, path, success } => {
                    let started = downloads.lock().unwrap().remove(&url);
                    if let (true, Some(file)) = (success, path.or(started)) {
                        let _ = webview.app_handle().opener().reveal_item_in_dir(file);
                    }
                }
                _ => {}
            }
            true
        })
        .build()?;

    // On a Mac closing the window keeps the app, and its syncing, running
    #[cfg(target_os = "macos")]
    {
        let hidden = window.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = hidden.hide();
            }
        });
    }
    // Elsewhere it ends the app, also when a print window is still open
    #[cfg(not(target_os = "macos"))]
    {
        let app = app.clone();
        window.on_window_event(move |event| {
            if let tauri::WindowEvent::Destroyed = event {
                app.exit(0);
            }
        });
    }
    Ok(())
}

fn main() {
    let builder = tauri::Builder::default()
        // Two copies would share, and could damage, the same offline data
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show_main(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_asynchronous_uri_scheme_protocol(pages::SCHEME, pages::handle)
        .invoke_handler(tauri::generate_handler![
            set_server_url,
            set_theme,
            set_language,
            print::open_print_window,
            print::print_window
        ])
        .manage(print::PrintWindows::default())
        .setup(|app| {
            let handle = app.handle();
            app.manage(Desktop::load(app.path().app_config_dir()?.join("settings.json")));
            app.manage(pages::Files::of(handle));
            open_main(handle)?;
            Ok(())
        });
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(|app| menu::build(app, false))
        .on_menu_event(|app, event| menu::clicked(app, event.id().as_ref()));

    builder
        .build(tauri::generate_context!())
        .expect("the app starts")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                show_main(_app);
            }
        });
}
