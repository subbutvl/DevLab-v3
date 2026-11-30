//! Text from outside, for native dialogs.

/// Drops control and invisible characters, which could change how a question reads, and
/// limits the length.
pub fn readable(text: &str, max_chars: usize) -> String {
    text.chars()
        .filter(|c| {
            !c.is_control()
                && !matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}'
                    | '\u{2060}'..='\u{206f}' | '\u{feff}')
        })
        .take(max_chars)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn drops_what_could_disguise_text() {
        assert_eq!(readable("src/a b.md", 100), "src/a b.md");
        assert_eq!(readable("a\n\nb\u{202e}c\u{200b}\u{feff}d\0", 100), "abcd");
        assert_eq!(readable("über ✓", 6), "über ✓");
        assert_eq!(readable("long", 2), "lo");
    }
}
