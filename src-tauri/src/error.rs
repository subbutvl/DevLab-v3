//! The one error type every command returns. Serializes to `{ code, message, detail? }`,
//! parsed on the TypeScript side by `src/lib/ipc/errors.ts`.

use serde::Serialize;
use std::fmt;
use std::io;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    NotAllowed,
    NotFound,
    Timeout,
    GitFailed,
    LaunchFailed,
    InvalidInput,
    /// Git may not change the repository yet (`security/trusted.rs`).
    NotTrusted,
    /// Someone else changed it, or the name is taken.
    Conflict,
    /// The user stopped it.
    Cancelled,
    Io,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

pub type AppResult<T> = Result<T, AppError>;

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            detail: None,
        }
    }

    pub fn with_detail(mut self, detail: impl Into<String>) -> Self {
        self.detail = Some(detail.into());
        self
    }

    pub fn not_allowed(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotAllowed, message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotFound, message)
    }

    pub fn invalid_input(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidInput, message)
    }

    /// Wraps an I/O error, mapping "not found" to [`ErrorCode::NotFound`].
    pub fn io(context: impl Into<String>, error: &io::Error) -> Self {
        let code = if error.kind() == io::ErrorKind::NotFound {
            ErrorCode::NotFound
        } else {
            ErrorCode::Io
        };
        Self::new(code, context).with_detail(error.to_string())
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?}: {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serializes_to_the_ipc_shape() {
        let error = AppError::not_allowed("Outside roots").with_detail("C:\\x");
        let json = serde_json::to_value(&error).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "code": "NOT_ALLOWED", "message": "Outside roots", "detail": "C:\\x" })
        );
    }

    #[test]
    fn omits_missing_detail() {
        let json = serde_json::to_value(AppError::invalid_input("bad")).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "code": "INVALID_INPUT", "message": "bad" })
        );
    }

    #[test]
    fn maps_io_not_found() {
        let error = AppError::io("read", &io::Error::from(io::ErrorKind::NotFound));
        assert_eq!(error.code, ErrorCode::NotFound);
        let error = AppError::io("read", &io::Error::from(io::ErrorKind::PermissionDenied));
        assert_eq!(error.code, ErrorCode::Io);
    }
}
