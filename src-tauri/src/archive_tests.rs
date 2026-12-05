use super::*;
use crate::health::tests::link_dir;
use std::fs;
use std::io::Seek;

struct Setup {
    _dir: tempfile::TempDir,
    base: PathBuf,
    root: PathBuf,
    archive: PathBuf,
    project: PathBuf,
}

fn setup() -> Setup {
    let dir = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(dir.path()).unwrap();
    let root = base.join("root");
    let archive = root.join("archive");
    let project = root.join("app");
    fs::create_dir_all(&archive).unwrap();
    fs::create_dir_all(project.join("src")).unwrap();
    fs::create_dir_all(project.join("empty")).unwrap();
    fs::create_dir_all(project.join(".git")).unwrap();
    fs::create_dir_all(project.join("node_modules/pkg")).unwrap();
    fs::write(project.join("README.md"), "# App\n").unwrap();
    fs::write(project.join("src/main.ts"), "console.log(1);\n").unwrap();
    fs::write(project.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
    fs::write(project.join("node_modules/pkg/index.js"), "x").unwrap();
    fs::create_dir_all(base.join("outside")).unwrap();
    Setup {
        _dir: dir,
        base,
        root,
        archive,
        project,
    }
}

fn plan_for(s: &Setup, kind: Kind, include_build: bool) -> AppResult<Plan> {
    plan(
        &s.project,
        &s.archive,
        std::slice::from_ref(&s.root),
        kind,
        &["node_modules".to_string()],
        include_build,
        &AtomicBool::new(false),
    )
}

/// Instead of the trash: a rename next to it, so the test can see what was "trashed".
fn fake_trash(path: &Path) -> AppResult<()> {
    let mut trashed = path.as_os_str().to_owned();
    trashed.push(".trashed");
    fs::rename(path, trashed).map_err(|error| AppError::io("fake trash", &error))
}

fn failing_trash(_: &Path) -> AppResult<()> {
    Err(AppError::new(ErrorCode::Io, "The Recycle Bin is off."))
}

fn trashed(path: &Path) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(".trashed");
    PathBuf::from(name)
}

fn zip_names(path: &Path) -> Vec<String> {
    let mut zip = zip::ZipArchive::new(File::open(path).unwrap()).unwrap();
    let mut names: Vec<String> = (0..zip.len())
        .map(|i| zip.by_index(i).unwrap().name().unwrap().to_string())
        .collect();
    names.sort();
    names
}

#[test]
fn the_archive_folder_must_be_a_folder_inside_a_scan_root() {
    let s = setup();
    let roots = [s.root.clone()];
    assert_eq!(check_folder(&s.archive, &roots).unwrap(), s.archive);
    assert_eq!(
        check_folder(&s.base.join("outside"), &roots)
            .unwrap_err()
            .code,
        ErrorCode::NotAllowed
    );
    assert_eq!(
        check_folder(&s.root.join("..").join("outside"), &roots)
            .unwrap_err()
            .code,
        ErrorCode::NotAllowed
    );
    assert_eq!(
        check_folder(&s.root, &roots).unwrap_err().code,
        ErrorCode::InvalidInput
    );
    assert_eq!(
        check_folder(&s.project.join("README.md"), &roots)
            .unwrap_err()
            .code,
        ErrorCode::InvalidInput
    );
    // A link inside the root that leads out of it.
    link_dir(&s.base.join("outside"), &s.root.join("way-out"));
    assert_eq!(
        check_folder(&s.root.join("way-out"), &roots)
            .unwrap_err()
            .code,
        ErrorCode::NotAllowed
    );
}

#[test]
fn the_store_keeps_the_folder_and_forgets_it() {
    let s = setup();
    let file = s.base.join("archive.json");
    let store = ArchiveStore::load(file.clone());
    assert_eq!(store.get().unwrap(), None);
    store.set(Some(s.archive.clone())).unwrap();
    assert_eq!(
        ArchiveStore::load(file.clone()).get().unwrap(),
        Some(s.archive.clone())
    );
    store.set(None).unwrap();
    assert_eq!(ArchiveStore::load(file).get().unwrap(), None);
}

#[test]
fn plans_a_move_to_a_free_name() {
    let s = setup();
    let plan = plan_for(&s, Kind::Move, false).unwrap();
    assert_eq!(plan.destination, s.archive.join("app"));
    assert_eq!(plan.files, 4);
    assert!(plan.left_out.is_empty());

    fs::create_dir(s.archive.join("app")).unwrap();
    fs::write(s.archive.join("app-2"), "a file takes the name too").unwrap();
    assert_eq!(
        plan_for(&s, Kind::Move, false).unwrap().destination,
        s.archive.join("app-3")
    );
    let zip = plan_for(&s, Kind::Zip, false).unwrap();
    assert_eq!(zip.destination, s.archive.join("app.zip"));
    assert_eq!(zip.left_out, ["node_modules"]);
    assert_eq!(zip.files, 3, "without the build folder");
}

#[test]
fn refuses_scan_roots_and_the_archive_folder_in_or_around_the_project() {
    let s = setup();
    let check = |project: &Path, archive: &Path| {
        plan(
            project,
            archive,
            std::slice::from_ref(&s.root),
            Kind::Move,
            &[],
            false,
            &AtomicBool::new(false),
        )
        .unwrap_err()
        .message
    };
    assert!(check(&s.root, &s.archive).contains("scan root"));
    let inside = s.project.join("src");
    assert!(check(&s.project, &inside).contains("inside this project"));
    let archived = s.archive.join("old");
    fs::create_dir(&archived).unwrap();
    assert!(check(&archived, &s.archive).contains("already in the archive folder"));
}

#[test]
fn a_zip_refuses_links_but_not_in_build_folders_it_leaves_out() {
    let s = setup();
    link_dir(
        &s.base.join("outside"),
        &s.project.join("node_modules").join("linked"),
    );
    assert!(plan_for(&s, Kind::Zip, false).is_ok());
    let included = plan_for(&s, Kind::Zip, true).unwrap_err();
    assert_eq!(included.code, ErrorCode::Conflict);
    assert_eq!(included.detail.as_deref(), Some("node_modules/linked"));

    link_dir(
        &s.base.join("outside"),
        &s.project.join("src").join("shared"),
    );
    let refused = plan_for(&s, Kind::Zip, false).unwrap_err();
    assert_eq!(refused.detail.as_deref(), Some("src/shared"));
    // Moving keeps links as they are.
    assert!(plan_for(&s, Kind::Move, false).is_ok());
}

#[test]
fn moves_the_project_and_never_onto_something_that_exists() {
    let s = setup();
    let plan = plan_for(&s, Kind::Move, false).unwrap();
    fs::create_dir(&plan.destination).unwrap();
    assert_eq!(
        move_project(&s.project, &plan.destination)
            .unwrap_err()
            .code,
        ErrorCode::Conflict
    );
    assert!(s.project.join("README.md").is_file(), "nothing moved");

    fs::remove_dir(&plan.destination).unwrap();
    move_project(&s.project, &plan.destination).unwrap();
    assert!(!s.project.exists());
    assert!(plan.destination.join("src/main.ts").is_file());
}

#[test]
fn zips_checks_and_then_trashes_the_project() {
    let s = setup();
    let plan = plan_for(&s, Kind::Zip, false).unwrap();
    let mut steps = Vec::new();
    zip_project(
        &s.project,
        &plan,
        &AtomicBool::new(false),
        fake_trash,
        &mut |step, _, _| {
            if steps.last() != Some(&step) {
                steps.push(step);
            }
        },
    )
    .unwrap();
    assert_eq!(steps, [Step::Zipping, Step::Checking, Step::Trashing]);
    assert_eq!(
        zip_names(&plan.destination),
        [
            ".git/",
            ".git/HEAD",
            "README.md",
            "empty/",
            "src/",
            "src/main.ts"
        ]
    );
    assert!(!s.project.exists());
    assert!(trashed(&s.project)
        .join("node_modules/pkg/index.js")
        .is_file());

    let mut zip = zip::ZipArchive::new(File::open(&plan.destination).unwrap()).unwrap();
    let mut text = String::new();
    zip.by_name("src/main.ts")
        .unwrap()
        .read_to_string(&mut text)
        .unwrap();
    assert_eq!(text, "console.log(1);\n");
}

#[test]
fn includes_build_folders_when_asked() {
    let s = setup();
    let plan = plan_for(&s, Kind::Zip, true).unwrap();
    zip_project(
        &s.project,
        &plan,
        &AtomicBool::new(false),
        fake_trash,
        &mut |_, _, _| {},
    )
    .unwrap();
    assert!(zip_names(&plan.destination).contains(&"node_modules/pkg/index.js".to_string()));
}

#[test]
fn a_cancel_or_a_failure_keeps_the_project_and_trashes_the_zip() {
    let s = setup();
    // Cancelled before anything was written: there's no zip at all.
    let plan = plan_for(&s, Kind::Zip, false).unwrap();
    let early = zip_project(
        &s.project,
        &plan,
        &AtomicBool::new(true),
        fake_trash,
        &mut |_, _, _| {},
    );
    assert_eq!(early.unwrap_err().code, ErrorCode::Cancelled);
    assert!(!plan.destination.exists() && !trashed(&plan.destination).exists());

    // Cancelled while zipping.
    let cancel = AtomicBool::new(false);
    let error = zip_project(&s.project, &plan, &cancel, fake_trash, &mut |_, _, _| {
        cancel.store(true, Ordering::Relaxed);
    })
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Cancelled);
    assert!(s.project.join("README.md").is_file());
    assert!(!plan.destination.exists());
    assert!(
        trashed(&plan.destination).is_file(),
        "the zip went to the trash"
    );

    // The project itself can't be trashed: it stays, and the zip is ready.
    let plan = plan_for(&s, Kind::Zip, false).unwrap();
    let error = zip_project(
        &s.project,
        &plan,
        &AtomicBool::new(false),
        failing_trash,
        &mut |_, _, _| {},
    )
    .unwrap_err();
    assert!(
        error.message.starts_with("The zip is ready"),
        "{}",
        error.message
    );
    assert!(s.project.join("README.md").is_file());
    assert!(plan.destination.is_file());
}

#[test]
fn never_overwrites_a_zip_that_appeared_after_the_check() {
    let s = setup();
    let plan = plan_for(&s, Kind::Zip, false).unwrap();
    fs::write(&plan.destination, "someone else's").unwrap();
    let error = zip_project(
        &s.project,
        &plan,
        &AtomicBool::new(false),
        fake_trash,
        &mut |_, _, _| {},
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::Conflict);
    assert_eq!(
        fs::read_to_string(&plan.destination).unwrap(),
        "someone else's"
    );
    assert!(s.project.join("README.md").is_file());
}

#[test]
fn the_check_finds_a_damaged_zip_and_missing_or_extra_files() {
    let s = setup();
    // Bytes that don't compress, so a damaged byte is in the data.
    let mut state: u32 = 1;
    let noise: Vec<u8> = (0..64 * 1024)
        .map(|_| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (state >> 24) as u8
        })
        .collect();
    fs::write(s.project.join("src/noise.bin"), &noise).unwrap();
    let cancel = AtomicBool::new(false);
    let listing = list(&s.project, &[], &cancel).unwrap();
    let zip_path = s.base.join("test.zip");
    write_zip(
        File::create_new(&zip_path).unwrap(),
        &listing,
        &cancel,
        &mut |_, _, _| {},
    )
    .unwrap();
    check_zip(&zip_path, &listing, &cancel, &mut |_, _, _| {}).unwrap();

    let mut fewer = list(&s.project, &[], &cancel).unwrap();
    fewer.files.pop();
    assert!(check_zip(&zip_path, &fewer, &cancel, &mut |_, _, _| {}).is_err());
    fs::write(s.project.join("new.txt"), "x").unwrap();
    let more = list(&s.project, &[], &cancel).unwrap();
    assert!(check_zip(&zip_path, &more, &cancel, &mut |_, _, _| {}).is_err());

    let mut file = fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(&zip_path)
        .unwrap();
    let length = file.metadata().unwrap().len();
    file.seek(io::SeekFrom::Start(length / 2)).unwrap();
    let mut byte = [0_u8];
    file.read_exact(&mut byte).unwrap();
    file.seek(io::SeekFrom::Start(length / 2)).unwrap();
    file.write_all(&[byte[0] ^ 0xff]).unwrap();
    drop(file);
    assert!(check_zip(&zip_path, &listing, &cancel, &mut |_, _, _| {}).is_err());
}

#[test]
fn notices_a_file_that_changed_while_it_was_zipped() {
    let s = setup();
    let listing = list(&s.project, &[], &AtomicBool::new(false)).unwrap();
    let entry = listing
        .files
        .iter()
        .find(|e| e.name == "README.md")
        .unwrap();
    assert!(unchanged(entry, entry.size).is_ok());
    assert!(unchanged(entry, entry.size - 1).is_err());
    fs::write(&entry.path, "# App, longer now\n").unwrap();
    assert_eq!(
        unchanged(entry, entry.size).unwrap_err().code,
        ErrorCode::Conflict
    );
}

#[test]
fn converts_times_for_the_zip() {
    // 2026-12-05 10:20:30 UTC.
    let time = SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(1_796_466_030);
    let date = dos_time(Some(time));
    assert_eq!(
        (
            date.year(),
            date.month(),
            date.day(),
            date.hour(),
            date.minute(),
            date.second()
        ),
        (2026, 12, 5, 10, 20, 30)
    );
    // Before 1980 the zip format has nothing, so it's 1980.
    assert_eq!(dos_time(None).year(), 1980);
}
