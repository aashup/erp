//! Which ERP server this computer uses, and passing the page's /api requests on to it. The page sees
//! one address for everything, so the web app needs no CORS and no separate API address.

use std::time::Duration;

use tauri::http::{header, HeaderMap, HeaderName, Method, Request, Response, StatusCode};
use url::{Host, Url};

/// Used until the user picks another server on the sign-in screen.
pub const DEFAULT_URL: &str = "https://api.xtrox.com";

/// The server's origin, or None if it is not an address we may send passwords to.
pub fn normalize_url(input: &str) -> Option<String> {
    let text = input.trim();
    let url = if text.contains("://") {
        Url::parse(text)
    } else {
        Url::parse(&format!("https://{text}"))
    }
    .ok()?;
    if !url.username().is_empty() || url.password().is_some() {
        return None;
    }
    // Plain http only inside the shop's own network
    let allowed = match url.scheme() {
        "https" => url.host().is_some(),
        "http" => match url.host()? {
            Host::Domain(name) => name == "localhost" || name.strip_suffix(".local").is_some_and(|n| !n.contains('.')),
            Host::Ipv4(ip) => ip.is_loopback() || ip.is_private(),
            Host::Ipv6(ip) => ip.is_loopback(),
        },
        _ => false,
    };
    allowed.then(|| url.origin().ascii_serialization())
}

pub fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(300)) // large uploads and imports; the page sets shorter limits itself
        .build()
        .expect("the HTTP client starts")
}

pub async fn answers(client: &reqwest::Client, server: &str) -> bool {
    let request = client.get(format!("{server}/up")).timeout(Duration::from_secs(10));
    request.send().await.is_ok_and(|answer| answer.status().is_success())
}

/// Headers that belong to one connection, or that say where the page runs.
const NOT_SENT: [HeaderName; 8] = [
    header::ORIGIN,
    header::REFERER,
    header::HOST,
    header::COOKIE,
    header::CONTENT_LENGTH,
    header::CONNECTION,
    header::ACCEPT_ENCODING, // the client asks for what it can unpack
    header::TRANSFER_ENCODING,
];
/// The body is already unpacked, and the app signs in with a token rather than cookies.
const NOT_RETURNED: [HeaderName; 5] = [
    header::CONTENT_ENCODING,
    header::CONTENT_LENGTH,
    header::TRANSFER_ENCODING,
    header::CONNECTION,
    header::SET_COOKIE,
];

fn without(mut headers: HeaderMap, names: &[HeaderName]) -> HeaderMap {
    for name in names {
        headers.remove(name);
    }
    headers
}

pub async fn forward(client: &reqwest::Client, server: &str, request: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let (parts, body) = request.into_parts();
    let path = parts.uri.path_and_query().map_or("/", |p| p.as_str());
    let mut outgoing = client
        .request(parts.method.clone(), format!("{server}{path}"))
        .headers(without(parts.headers, &NOT_SENT));
    if parts.method != Method::GET && parts.method != Method::HEAD {
        outgoing = outgoing.body(body);
    }

    let received = async {
        let answer = outgoing.send().await?;
        let (status, headers) = (answer.status(), answer.headers().clone());
        Ok::<_, reqwest::Error>((status, headers, answer.bytes().await?))
    };
    match received.await {
        Ok((status, headers, bytes)) => {
            let mut response = Response::new(bytes.to_vec());
            *response.status_mut() = status;
            *response.headers_mut() = without(headers, &NOT_RETURNED);
            response
        }
        Err(_) => unreachable(),
    }
}

/// The web app treats 502 as "no answer": it saves offline and shows saved pages.
fn unreachable() -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::BAD_GATEWAY)
        .header("X-Desktop-Unreachable", "1") // see fetch in bridge.js
        .body(Vec::new())
        .expect("a valid answer")
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn accepts_only_addresses_that_are_safe_to_sign_in_to() {
        for (input, expected) in [
            (" erp.example.com/ ", "https://erp.example.com"),
            ("http://192.168.1.10:8000/api", "http://192.168.1.10:8000"),
            ("http://localhost:8000", "http://localhost:8000"),
            ("http://shop.local", "http://shop.local"),
        ] {
            assert_eq!(normalize_url(input).as_deref(), Some(expected), "{input}");
        }
        for bad in [
            "http://erp.example.com",
            "http://192.168.1.10.evil.com",
            "http://evil.com.local.evil.com",
            "https://a:b@erp.example.com",
            "ftp://x",
            "file:///etc",
            "",
        ] {
            assert_eq!(normalize_url(bad), None, "{bad}");
        }
    }

    #[tokio::test]
    async fn passes_requests_on_without_the_pages_own_headers() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let server = format!("http://{}", listener.local_addr().unwrap());
        let seen = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut text = String::new();
            while !text.contains("राम") {
                let mut buffer = [0; 4096];
                let count = socket.read(&mut buffer).await.unwrap();
                assert!(count > 0, "the body never arrived");
                text += std::str::from_utf8(&buffer[..count]).unwrap();
            }
            let answer = "HTTP/1.1 422 Refused\r\nSet-Cookie: a=b\r\nX-Test: yes\r\nContent-Length: 8\r\n\r\n{\"ok\":1}";
            socket.write_all(answer.as_bytes()).await.unwrap();
            text.to_lowercase()
        });
        let request = Request::post("erp://localhost/api/v1/parties?page=2")
            .header("Authorization", "Bearer t")
            .header("Origin", "erp://localhost")
            .body("{\"name\":\"राम\"}".into())
            .unwrap();

        let answer = forward(&client(), &server, request).await;

        let sent = seen.await.unwrap();
        assert!(sent.starts_with("post /api/v1/parties?page=2 http/1.1"), "{sent}");
        assert!(sent.contains("authorization: bearer t"));
        assert!(!sent.contains("origin:"));
        assert_eq!(answer.status(), 422);
        assert_eq!(answer.headers()["x-test"], "yes");
        assert!(!answer.headers().contains_key("set-cookie"));
        assert_eq!(answer.body(), b"{\"ok\":1}");
    }

    #[tokio::test]
    async fn no_answer_is_502_which_the_page_treats_as_offline() {
        let request = Request::get("erp://localhost/api/v1/items").body(Vec::new()).unwrap();
        let answer = forward(&client(), "http://127.0.0.1:1", request).await;
        assert_eq!(answer.status(), StatusCode::BAD_GATEWAY);
        assert!(answer.headers().contains_key("x-desktop-unreachable"));
    }
}
