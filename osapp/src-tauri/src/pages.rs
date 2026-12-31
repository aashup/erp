//! Answers every request the windows make to erp://localhost: the web app from inside the program,
//! pages to print, native questions, and /api from the ERP server.

use std::collections::HashSet;

use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, UriSchemeContext, UriSchemeResponder, Wry};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

use crate::{print, server, Desktop, MAIN};

/// Used on every system. Windows shows it as http://erp.localhost. Changing it loses offline data.
pub const SCHEME: &str = "erp";

/// Scripts in invoice templates never run.
const PRINT_POLICY: &str = "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https: http:; font-src 'self' data:";

/// Names of the web app's own files.
pub struct Files(HashSet<String>);

impl Files {
    pub fn of(app: &AppHandle) -> Self {
        Self(app.asset_resolver().iter().map(|(name, _)| name.trim_start_matches('/').to_owned()).collect())
    }
}

pub fn handle(context: UriSchemeContext<'_, Wry>, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = context.app_handle().clone();
    let from_main = context.webview_label() == MAIN;
    let path = request.uri().path().to_owned();

    if let Some(label) = path.strip_prefix("/__print/") {
        responder.respond(match print::html(&app, label) {
            Some(html) => page(html.into_bytes(), PRINT_POLICY),
            None => status(StatusCode::NOT_FOUND),
        });
    } else if let (Some(kind), true) = (path.strip_prefix("/__desktop/"), from_main) {
        ask(&app, kind, &String::from_utf8_lossy(request.body()), responder);
    } else if path.starts_with("/api/") || path == "/up" {
        if !from_main {
            return responder.respond(status(StatusCode::NOT_FOUND));
        }
        tauri::async_runtime::spawn(async move {
            let state = app.state::<Desktop>();
            let server = state.server_url();
            responder.respond(server::forward(&state.client, &server, request).await);
        });
    } else {
        responder.respond(file(&app, &path));
    }
}

fn page(body: Vec<u8>, policy: &str) -> Response<Vec<u8>> {
    Response::builder()
        .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
        .header(header::CONTENT_SECURITY_POLICY, policy)
        .body(body)
        .expect("a valid answer")
}

fn status(code: StatusCode) -> Response<Vec<u8>> {
    let mut response = Response::new(Vec::new());
    *response.status_mut() = code;
    response
}

fn file(app: &AppHandle, path: &str) -> Response<Vec<u8>> {
    let name = path.trim_start_matches('/');
    let is_file = app.state::<Files>().0.contains(name) && name != "index.html";
    if !is_file && name.starts_with("assets/") {
        return status(StatusCode::NOT_FOUND);
    }
    // Every other path is a screen of the app, such as /sales/invoices
    let Some(asset) = app.asset_resolver().get(if is_file { name } else { "index.html" }.to_owned()) else {
        return status(StatusCode::NOT_FOUND);
    };
    if is_file {
        return Response::builder()
            .header(header::CONTENT_TYPE, asset.mime_type)
            .body(asset.bytes)
            .expect("a valid answer");
    }
    let html = String::from_utf8_lossy(&asset.bytes).replacen(
        "<html",
        &format!("<html data-server-url=\"{}\"", app.state::<Desktop>().server_url()),
        1,
    );
    page(html.into_bytes(), asset.csp_header.as_deref().unwrap_or("default-src 'self'"))
}

/// confirm() and alert() on a Mac (bridge.js). The page waits until the user answers.
fn ask(app: &AppHandle, kind: &str, message: &str, responder: UriSchemeResponder) {
    let hindi = app.state::<Desktop>().hindi();
    let (ok, cancel) = if hindi { ("ठीक है", "रद्द करें") } else { ("OK", "Cancel") };
    let buttons = match kind {
        "confirm" => MessageDialogButtons::OkCancelCustom(ok.into(), cancel.into()),
        "alert" => MessageDialogButtons::OkCustom(ok.into()),
        _ => return responder.respond(status(StatusCode::NOT_FOUND)),
    };
    let mut dialog = app.dialog().message(message).title("ERP X").buttons(buttons);
    if let Some(window) = app.get_webview_window(MAIN) {
        dialog = dialog.parent(&window);
    }
    dialog.show(move |yes| responder.respond(Response::new(if yes { b"yes".to_vec() } else { b"no".to_vec() })));
}
