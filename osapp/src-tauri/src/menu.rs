//! The menu bar on a Mac, in the app's language. Windows shows none: Ctrl+P, Ctrl+R and copy and
//! paste are part of its web view.

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Manager, Wry};

pub fn build(app: &AppHandle, hindi: bool) -> tauri::Result<Menu<Wry>> {
    let t = |english: &'static str, hindi_text: &'static str| if hindi { hindi_text } else { english };
    let line = || PredefinedMenuItem::separator(app);
    let name = &app.package_info().name;

    let about = if hindi { format!("{name} के बारे में") } else { format!("About {name}") };
    let quit = if hindi { format!("{name} बंद करें") } else { format!("Quit {name}") };
    let hide = if hindi { format!("{name} छिपाएँ") } else { format!("Hide {name}") };

    Menu::with_items(app, &[
        &Submenu::with_items(app, name, true, &[
            &PredefinedMenuItem::about(app, Some(&about), None)?,
            &line()?,
            &PredefinedMenuItem::hide(app, Some(&hide))?,
            &PredefinedMenuItem::hide_others(app, Some(t("Hide Others", "बाकी छिपाएँ")))?,
            &PredefinedMenuItem::show_all(app, Some(t("Show All", "सभी दिखाएँ")))?,
            &line()?,
            &PredefinedMenuItem::quit(app, Some(&quit))?,
        ])?,
        &Submenu::with_items(app, t("File", "फ़ाइल"), true, &[
            &MenuItem::with_id(app, "print", t("Print…", "प्रिंट करें…"), true, Some("Cmd+P"))?,
            &PredefinedMenuItem::close_window(app, Some(t("Close Window", "विंडो बंद करें")))?,
        ])?,
        &Submenu::with_items(app, t("Edit", "संपादन"), true, &[
            &PredefinedMenuItem::undo(app, Some(t("Undo", "पूर्ववत करें")))?,
            &PredefinedMenuItem::redo(app, Some(t("Redo", "फिर से करें")))?,
            &line()?,
            &PredefinedMenuItem::cut(app, Some(t("Cut", "काटें")))?,
            &PredefinedMenuItem::copy(app, Some(t("Copy", "कॉपी करें")))?,
            &PredefinedMenuItem::paste(app, Some(t("Paste", "पेस्ट करें")))?,
            &PredefinedMenuItem::select_all(app, Some(t("Select All", "सभी चुनें")))?,
        ])?,
        &Submenu::with_items(app, t("View", "दृश्य"), true, &[
            &MenuItem::with_id(app, "reload", t("Reload", "फिर से लोड करें"), true, Some("Cmd+R"))?,
            &PredefinedMenuItem::fullscreen(app, Some(t("Full Screen", "पूर्ण स्क्रीन")))?,
        ])?,
        &Submenu::with_id_and_items(app, WINDOW_SUBMENU_ID, t("Window", "विंडो"), true, &[
            &PredefinedMenuItem::minimize(app, Some(t("Minimize", "छोटा करें")))?,
            &PredefinedMenuItem::maximize(app, Some(t("Zoom", "बड़ा करें")))?,
        ])?,
    ])
}

pub fn clicked(app: &AppHandle, id: &str) {
    let windows = app.webview_windows();
    let Some(window) = windows.values().find(|w| w.is_focused().unwrap_or(false)) else { return };
    let _ = match id {
        "print" => window.print(),
        "reload" => window.reload(),
        _ => Ok(()),
    };
}
