//! Hides secrets in a run's output before it reaches the webview or the database (AGENTS.md
//! rule 5). A build prints what its scripts print, so this hides the values of environment
//! variables whose names say that they are secret, and text that looks like a known kind of
//! token, a bearer token, or a password in a URL. It can't find every secret.

const HIDDEN: &str = "[hidden]";
/// Shorter values would hide ordinary words.
const MIN_SECRET: usize = 8;
const MIN_TOKEN: usize = 16;

const SECRET_NAMES: [&str; 9] = [
    "TOKEN",
    "SECRET",
    "PASSWORD",
    "PASSWD",
    "API_KEY",
    "APIKEY",
    "ACCESS_KEY",
    "PRIVATE_KEY",
    "CREDENTIAL",
];

/// Prefixes of well-known tokens (GitHub, npm, GitLab, Slack, OpenAI-style, AWS keys).
const TOKEN_PREFIXES: [&str; 13] = [
    "github_pat_",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "npm_",
    "glpat-",
    "xoxb-",
    "xoxp-",
    "sk-",
    "AKIA",
    "Bearer ",
];

pub struct Redactor {
    /// Longest first, so a secret that contains another one is hidden whole.
    secrets: Vec<String>,
}

fn is_secret_name(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    SECRET_NAMES.iter().any(|part| upper.contains(part)) || upper.ends_with("_AUTH")
}

fn is_token_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.' | '/' | '+' | '=')
}

impl Redactor {
    /// From DevLab's own environment, which the run inherits.
    pub fn from_env() -> Self {
        Self::new(std::env::vars_os().filter_map(|(name, value)| {
            Some((name.into_string().ok()?, value.into_string().ok()?))
        }))
    }

    pub fn new(vars: impl IntoIterator<Item = (String, String)>) -> Self {
        let mut secrets: Vec<String> = vars
            .into_iter()
            .filter(|(name, value)| is_secret_name(name) && value.trim().len() >= MIN_SECRET)
            .map(|(_, value)| value.trim().to_string())
            .collect();
        secrets.sort_by_key(|secret| std::cmp::Reverse(secret.len()));
        secrets.dedup();
        Self { secrets }
    }

    pub fn line(&self, line: &str) -> String {
        let mut text = line.to_string();
        for secret in &self.secrets {
            if text.contains(secret.as_str()) {
                text = text.replace(secret.as_str(), HIDDEN);
            }
        }
        hide_url_passwords(&hide_tokens(&text))
    }
}

/// Keeps a known prefix and hides what follows it, if that is long enough to be a token.
fn hide_tokens(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    'outer: while !rest.is_empty() {
        for prefix in TOKEN_PREFIXES {
            // Only at the start of a word, so "risk-free" isn't a token.
            let at_word_start = out.chars().last().is_none_or(|c| !is_token_char(c));
            if at_word_start && rest.starts_with(prefix) {
                let after = &rest[prefix.len()..];
                let length: usize = after
                    .chars()
                    .take_while(|&c| is_token_char(c))
                    .map(char::len_utf8)
                    .sum();
                if length >= MIN_TOKEN {
                    out.push_str(prefix);
                    out.push_str(HIDDEN);
                    rest = &after[length..];
                    continue 'outer;
                }
            }
        }
        let mut chars = rest.chars();
        if let Some(c) = chars.next() {
            out.push(c);
        }
        rest = chars.as_str();
    }
    out
}

/// `scheme://user:password@host` → `scheme://user:[hidden]@host`.
fn hide_url_passwords(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(start) = rest.find("://") {
        let (before, after) = rest.split_at(start + 3);
        out.push_str(before);
        let end = after
            .find(|c: char| c.is_whitespace() || matches!(c, '/' | '"' | '\''))
            .unwrap_or(after.len());
        let authority = &after[..end];
        match (authority.rfind('@'), authority.find(':')) {
            (Some(at), Some(colon)) if colon < at => {
                out.push_str(&authority[..=colon]);
                out.push_str(HIDDEN);
                out.push_str(&authority[at..]);
            }
            _ => out.push_str(authority),
        }
        rest = &after[end..];
    }
    out.push_str(rest);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn redactor() -> Redactor {
        Redactor::new([
            ("GITHUB_TOKEN".to_string(), "abcdefgh12345678".to_string()),
            (
                "NPM_CONFIG__AUTH".to_string(),
                "c2VjcmV0dmFsdWU=".to_string(),
            ),
            ("MY_DB_PASSWORD".to_string(), "hunter2hunter2".to_string()),
            // Too short, or not a secret by its name.
            ("API_TOKEN".to_string(), "short".to_string()),
            ("PATH".to_string(), "/usr/local/bin".to_string()),
            ("PWD".to_string(), "/home/someone/project".to_string()),
        ])
    }

    #[test]
    fn hides_the_values_of_secret_variables() {
        let r = redactor();
        assert_eq!(r.line("token=abcdefgh12345678!"), "token=[hidden]!");
        assert_eq!(r.line("auth c2VjcmV0dmFsdWU="), "auth [hidden]");
        assert_eq!(r.line("pw hunter2hunter2"), "pw [hidden]");
        assert_eq!(
            r.line("in /usr/local/bin and /home/someone/project"),
            "in /usr/local/bin and /home/someone/project"
        );
        assert_eq!(r.line("short"), "short");
    }

    #[test]
    fn hides_text_that_looks_like_a_token() {
        let r = Redactor::new([]);
        let token = format!("ghp_{}", "a1".repeat(18));
        assert_eq!(
            r.line(&format!("using {token} now")),
            "using ghp_[hidden] now"
        );
        assert_eq!(
            r.line("Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.e30.abc"),
            "Authorization: Bearer [hidden]"
        );
        assert_eq!(r.line(&format!("x{token}")), format!("x{token}"));
        // Ordinary words and short ids stay.
        assert_eq!(
            r.line("sk-short and risk-free npm_ok"),
            "sk-short and risk-free npm_ok"
        );
        assert_eq!(r.line("✓ 42 modules — ünïcode"), "✓ 42 modules — ünïcode");
    }

    #[test]
    fn hides_passwords_in_urls() {
        let r = Redactor::new([]);
        assert_eq!(
            r.line("fetch https://me:s3cret@registry.example.com/pkg failed"),
            "fetch https://me:[hidden]@registry.example.com/pkg failed"
        );
        assert_eq!(
            r.line("see https://example.com:8080/a and http://host/x"),
            "see https://example.com:8080/a and http://host/x"
        );
    }
}
