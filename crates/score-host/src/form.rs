const MARK: &[u8] = b"\xef\xbb\xbf";

/// How a file is written, apart from its text. Whoever saves it again keeps that.
#[derive(Clone, Copy, Debug, Default)]
pub struct Form {
    /// Its lines end as on Windows.
    is_windows: bool,
    /// It starts with a byte-order mark.
    has_mark: bool,
}

impl Form {
    pub fn of(bytes: &[u8]) -> Self {
        Self {
            is_windows: bytes.windows(2).any(|two| two == b"\r\n"),
            has_mark: bytes.starts_with(MARK),
        }
    }

    pub fn bytes_of(self, text: &str) -> Vec<u8> {
        let mark = if self.has_mark { MARK } else { b"" };
        let lines = if self.is_windows {
            text.replace('\n', "\r\n")
        } else {
            text.into()
        };
        [mark, lines.as_bytes()].concat()
    }
}
