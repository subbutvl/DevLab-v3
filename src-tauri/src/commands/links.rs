//! Opening web links in the system browser: `link_open`.

use super::blocking;
use crate::error::{AppError, AppResult, ErrorCode};
use tauri::Url;

const MAX_URL_LENGTH: usize = 2_048;

/// Accepts only web links. Anything else could start a program (`file:`, `ms-settings:`,
/// `vscode:`…). A login in the link is refused too: `https://github.com@evil.example` looks
/// like GitHub but isn't.
fn check(url: &str) -> AppResult<Url> {
    let refuse = |message: &str| Err(AppError::invalid_input(message));
    if url.len() > MAX_URL_LENGTH {
        return refuse("This link is too long.");
    }
    let Ok(parsed) = Url::parse(url) else {
        return refuse("This isn't a valid link.");
    };
    if !matches!(parsed.scheme(), "http" | "https") {
        return refuse("DevLab only opens web links (http and https).");
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return refuse("This link contains a login, so DevLab won't open it.");
    }
    Ok(parsed)
}

/// Opens a web link in the system browser. Only what the parser returns is passed on: it
/// escapes spaces and quotes, and drops line breaks.
#[tauri::command]
pub async fn link_open(url: String) -> AppResult<()> {
    let url = check(&url)?;
    blocking(move || {
        open::that_detached(url.as_str()).map_err(|error| {
            AppError::new(ErrorCode::LaunchFailed, "Couldn't open the browser.")
                .with_detail(error.to_string())
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_web_links_and_escapes_them() {
        for (url, opened) in [
            ("https://example.com/a?b=c#d", "https://example.com/a?b=c#d"),
            ("HTTP://EXAMPLE.com", "http://example.com/"),
            (
                "https://example.com/a b\"c",
                "https://example.com/a%20b%22c",
            ),
            ("https://example.com/\r\n-x", "https://example.com/-x"),
        ] {
            assert_eq!(check(url).unwrap().as_str(), opened);
        }
    }

    #[test]
    fn refuses_everything_else() {
        let long = format!("https://example.com/{}", "a".repeat(MAX_URL_LENGTH));
        for url in [
            "",
            "example.com",
            "/etc/passwd",
            r"C:\Windows\System32\calc.exe",
            r"\\server\share\evil.exe",
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "data:text/html,hi",
            "ms-settings:display",
            "vscode://file/x",
            "mailto:someone@example.com",
            "--help",
            "https://",
            "https://github.com@evil.example/",
            "https://user:secret@example.com/",
            long.as_str(),
        ] {
            let error = check(url).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidInput, "{url}");
        }
    }
}
