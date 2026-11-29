//! IPC commands. Each is small and specific; every path goes through
//! `security::paths::ensure_allowed` (AGENTS.md → Where code goes).

pub mod fs;
pub mod roots;
pub mod scan;
