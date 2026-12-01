//! What DevLab can create (SPEC-phase-4.md §3). The webview only sends an id from this
//! list, so it can't choose a program or an argument.

use crate::error::{AppError, AppResult};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Template {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    /// The name of the template for `dotnet new`. They are part of the SDK.
    #[serde(skip)]
    short_name: &'static str,
}

pub const TEMPLATES: &[Template] = &[
    Template {
        id: "dotnet-webapi",
        label: ".NET Web API",
        description: "An HTTP API with ASP.NET Core",
        short_name: "webapi",
    },
    Template {
        id: "dotnet-blazor",
        label: "Blazor",
        description: "A web app in C#, with a few sample pages",
        short_name: "blazor",
    },
    Template {
        id: "dotnet-console",
        label: ".NET console app",
        description: "A program for the command line",
        short_name: "console",
    },
    Template {
        id: "dotnet-classlib",
        label: ".NET class library",
        description: "Code for other .NET projects to use",
        short_name: "classlib",
    },
];

pub fn find(id: &str) -> AppResult<Template> {
    let found = TEMPLATES.iter().find(|template| template.id == id);
    found.copied().ok_or_else(|| {
        AppError::invalid_input("DevLab doesn't know this template.").with_detail(id)
    })
}

impl Template {
    /// The arguments for `dotnet`. `name` passed `create::check_name`. The output is
    /// relative to the private folder that the tool works in.
    pub fn args(&self, name: &str) -> Vec<String> {
        [
            "new",
            self.short_name,
            "--name",
            name,
            "--output",
            name,
            // Nothing is downloaded.
            "--no-restore",
            "--no-update-check",
        ]
        .map(str::to_string)
        .to_vec()
    }
}
