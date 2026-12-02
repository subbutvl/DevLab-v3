//! Creating projects (SPEC-phase-4.md, ADR-0011). The only place outside the stack
//! providers that knows specific stacks: the webview must not choose what runs, so Rust
//! has the list of tools.

pub mod basics;
pub mod catalog;
pub mod code_tools;
pub mod create;
pub mod edits;
pub mod electron;
pub mod expo;
pub mod notes;
pub mod npm;
pub mod package_managers;
pub mod run;
pub mod steps;
pub mod styles;
pub mod templates;
pub mod tools;
pub mod ui_libraries;
