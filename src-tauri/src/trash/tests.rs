//! Tests that put something in the real Recycle Bin or Trash are ignored by default, so
//! they don't fill it on a developer's machine. CI runs them.

use super::*;
use std::fs;
use std::path::PathBuf;

fn setup() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let file = base.join("devlab-trash-test.txt");
    fs::write(&file, "precious").unwrap();
    (dir, base, file)
}

fn names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().into_string().unwrap())
        .collect();
    names.sort();
    names
}

#[test]
fn brings_a_file_back_if_it_was_erased_instead_of_recycled() {
    let (_dir, base, file) = setup();
    for failure in [Failure::NotRecycled, Failure::Other("broken".into())] {
        let error = keep_until_recycled(&file, |path| {
            fs::remove_file(path).unwrap(); // what Windows does to big files
            Err(failure)
        })
        .unwrap_err();
        assert!(error.message.contains("nothing was deleted"), "{error}");
        assert_eq!(fs::read_to_string(&file).unwrap(), "precious");
        assert_eq!(names(&base), ["devlab-trash-test.txt"]);
    }
}

#[test]
fn leaves_one_name_if_nothing_happened_or_it_was_recycled() {
    let (_dir, base, file) = setup();
    keep_until_recycled(&file, |_| Err(Failure::NotRecycled)).unwrap_err();
    assert_eq!(fs::read_to_string(&file).unwrap(), "precious");
    assert_eq!(names(&base), ["devlab-trash-test.txt"]);

    let bin = base.join("bin");
    keep_until_recycled(&file, |path| {
        fs::rename(path, &bin).unwrap();
        Ok(())
    })
    .unwrap();
    assert_eq!(names(&base), ["bin"]);
    assert_eq!(fs::read_to_string(bin).unwrap(), "precious");
}

#[test]
fn never_overwrites_a_new_file_when_bringing_one_back() {
    let (_dir, base, file) = setup();
    let error = keep_until_recycled(&file, |path| {
        fs::remove_file(path).unwrap();
        fs::write(path, "new and different").unwrap();
        Err(Failure::NotRecycled)
    })
    .unwrap_err();
    assert!(error.message.contains("Nothing is lost"), "{error}");
    assert_eq!(fs::read_to_string(&file).unwrap(), "new and different");

    let all = names(&base);
    assert_eq!(all.len(), 2, "{all:?}");
    assert!(error.message.contains(&all[0]), "{error}");
    assert_eq!(fs::read_to_string(base.join(&all[0])).unwrap(), "precious");
}

#[test]
fn deletes_nothing_without_a_second_name() {
    let (_dir, base, _file) = setup();
    let missing = base.join("missing.txt"); // it can't get a second name
    let error = keep_until_recycled(&missing, |_| panic!("must not be called")).unwrap_err();
    assert!(error.message.contains("nothing was deleted"), "{error}");
}

#[test]
fn refuses_missing_files() {
    let (_dir, base, _file) = setup();
    let error = move_to_trash(&base.join("gone")).unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);
}

/// Takes no space on disk, but is far too big for any Recycle Bin.
#[cfg(windows)]
fn write_huge(path: &Path) {
    let file = fs::File::create(path).unwrap();
    let status = std::process::Command::new("fsutil")
        .args(["sparse", "setflag"])
        .arg(path)
        .stdout(std::process::Stdio::null())
        .status()
        .unwrap();
    assert!(status.success());
    file.set_len(4 << 40).unwrap();
}

/// Nothing ends up in the Recycle Bin, so this can always run. Without the second name,
/// Windows erases the file for good. It must not open a dialog: the test would wait for it.
#[cfg(windows)]
#[test]
fn keeps_real_files_and_folders_that_are_too_big_to_recycle() {
    let (_dir, base, file) = setup();
    let huge = base.join("huge.bin");
    write_huge(&huge);
    let error = move_to_trash(&huge).unwrap_err();
    assert!(error.message.contains("nothing was deleted"), "{error}");
    assert_eq!(fs::metadata(&huge).unwrap().len(), 4 << 40);

    let folder = base.join("folder");
    fs::create_dir_all(folder.join("sub")).unwrap();
    fs::rename(&file, folder.join("a.txt")).unwrap();
    fs::rename(&huge, folder.join("sub").join("huge.bin")).unwrap();
    let error = move_to_trash(&folder).unwrap_err();
    assert!(error.message.contains("nothing was deleted"), "{error}");
    assert_eq!(names(&folder), ["a.txt", "sub"]);
    assert_eq!(names(&folder.join("sub")), ["huge.bin"]);
    assert_eq!(names(&base), ["folder"]);
}

#[cfg(any(windows, target_os = "macos"))]
#[test]
#[ignore = "puts files in the real trash"]
fn moves_real_files_and_folders_to_the_trash() {
    let (_dir, base, _file) = setup();
    // A name that would break out of a script or a command line.
    let file = base.join("devlab-trash-test ' $(x) & y; ü.txt");
    fs::write(&file, "x").unwrap();
    move_to_trash(&file).unwrap();

    let folder = base.join("devlab-trash-test-folder");
    fs::create_dir_all(folder.join("sub")).unwrap();
    fs::write(folder.join("sub").join("a.txt"), "x").unwrap();
    move_to_trash(&folder).unwrap();
    assert_eq!(names(&base), ["devlab-trash-test.txt"]);
}

/// CI turns the Recycle Bin off first (see `.github/workflows/ci.yml`).
#[cfg(windows)]
#[test]
#[ignore = "needs the Recycle Bin to be turned off"]
fn keeps_everything_when_the_recycle_bin_is_off() {
    let (_dir, base, file) = setup();
    let error = move_to_trash(&file).unwrap_err();
    assert!(error.message.contains("nothing was deleted"), "{error}");
    assert_eq!(fs::read_to_string(&file).unwrap(), "precious");

    let folder = base.join("folder");
    fs::create_dir_all(folder.join("empty")).unwrap();
    fs::write(folder.join("a.txt"), "x").unwrap();
    move_to_trash(&folder).unwrap_err();
    assert_eq!(names(&folder), ["a.txt", "empty"]);
    move_to_trash(&folder.join("empty")).unwrap_err();
    assert_eq!(names(&folder), ["a.txt", "empty"]);
    assert_eq!(names(&base), ["devlab-trash-test.txt", "folder"]);
}
