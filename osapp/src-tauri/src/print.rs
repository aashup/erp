//! Print windows: a finished page (invoice, receipt or labels) and the system's print dialog.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::{pages::SCHEME, MAIN};

#[derive(Default)]
pub struct PrintWindows {
    pages: Mutex<HashMap<String, Page>>,
    opened: AtomicU32,
}

struct Page {
    html: String,
    loaded: bool,
    /// print() was called before the page had loaded.
    print_when_loaded: bool,
}

pub fn html(app: &AppHandle, label: &str) -> Option<String> {
    app.state::<PrintWindows>().pages.lock().unwrap().get(label).map(|page| page.html.clone())
}

// Async, because creating a window in a blocking command hangs on Windows
#[tauri::command]
pub async fn open_print_window(
    app: AppHandle,
    window: WebviewWindow,
    html: String,
    width: Option<f64>,
    height: Option<f64>,
) -> Result<String, String> {
    if window.label() != MAIN {
        return Err("not allowed".into());
    }
    let windows = app.state::<PrintWindows>();
    let label = format!("print-{}", windows.opened.fetch_add(1, Ordering::Relaxed));
    let page = Page { html, loaded: false, print_when_loaded: false };
    windows.pages.lock().unwrap().insert(label.clone(), page);

    let url = format!("{SCHEME}://localhost/__print/{label}").parse().expect("a valid address");
    let created = WebviewWindowBuilder::new(&app, &label, WebviewUrl::CustomProtocol(url))
        .title("ERP X")
        .inner_size(width.unwrap_or(900.0).max(300.0), height.unwrap_or(700.0))
        .on_navigation(|url| url.path().starts_with("/__print/"))
        .on_page_load(|window, load| {
            if load.event() != PageLoadEvent::Finished {
                return;
            }
            let windows = window.state::<PrintWindows>();
            let print = windows.pages.lock().unwrap().get_mut(window.label()).is_some_and(|page| {
                page.loaded = true;
                std::mem::take(&mut page.print_when_loaded)
            });
            if print {
                let _ = window.print();
            }
        })
        .build();
    match created {
        Ok(window) => {
            let (app, closed) = (app.clone(), label.clone());
            window.on_window_event(move |event| {
                if let WindowEvent::Destroyed = event {
                    app.state::<PrintWindows>().pages.lock().unwrap().remove(&closed);
                }
            });
            Ok(label)
        }
        Err(error) => {
            windows.pages.lock().unwrap().remove(&label);
            Err(error.to_string())
        }
    }
}

#[tauri::command]
pub fn print_window(app: AppHandle, window: WebviewWindow, windows: State<'_, PrintWindows>, label: String) {
    if window.label() != MAIN {
        return;
    }
    let loaded = windows.pages.lock().unwrap().get_mut(&label).is_some_and(|page| {
        page.print_when_loaded = !page.loaded;
        page.loaded
    });
    if let (true, Some(target)) = (loaded, app.get_webview_window(&label)) {
        let _ = target.print();
    }
}
