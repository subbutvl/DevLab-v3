//! Creating projects (SPEC-phase-4.md, ADR-0011). The only place outside the stack
//! providers that knows specific stacks: the webview must not choose what runs, so Rust
//! has the list of tools.

pub mod create;
pub mod run;
pub mod templates;
pub mod tools;
