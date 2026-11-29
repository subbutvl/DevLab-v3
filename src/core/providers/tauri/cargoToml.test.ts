import { describe, expect, it } from "vitest";
import { parseCargoToml } from "./cargoToml";

describe("parseCargoToml", () => {
  it("reads the package and both dependency forms", () => {
    const manifest = parseCargoToml(`
[package]
name = "app" # the crate
version = '0.2.0'
description = "Desktop app"

[dependencies]
tauri = { version = "2.1.1", features = ["tray-icon"] }
serde = "1.0"
local = { path = "../local" }

[dev-dependencies]
tempfile = "3"

[profile.release]
lto = true
`);
    expect(manifest.name).toBe("app");
    expect(manifest.version).toBe("0.2.0");
    expect(manifest.description).toBe("Desktop app");
    expect(manifest.dependencies).toEqual([
      { name: "local", version: "", dev: false },
      { name: "serde", version: "1.0", dev: false },
      { name: "tauri", version: "2.1.1", dev: false },
      { name: "tempfile", version: "3", dev: true },
    ]);
  });

  it("ignores keys outside the known sections", () => {
    const manifest = parseCargoToml(
      '[workspace]\nname = "nope"\n[build-dependencies]\ntauri-build = "2"\n',
    );
    expect(manifest.name).toBeNull();
    expect(manifest.dependencies).toEqual([]);
  });
});
