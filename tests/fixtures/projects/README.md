# Fixture projects

Sample folders for provider and scanner tests (SPEC-phase-1.md §7).

- `_git/` stands in for `.git/`: Git cannot track a folder named `.git`. Test helpers copy a fixture to a temp folder and rename `_git` to `.git`.
- `markers.json` must equal the markers the TS providers send to the scanner (checked by a TS test); the Rust boundary test reads it.
- `expected.json` lists the projects the scanner should find, relative to this folder, with the default depth of 4.
