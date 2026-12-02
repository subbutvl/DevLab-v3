use super::super::templates::find;
use super::*;

#[test]
fn refuses_the_names_of_its_packages() {
    for name in FORBIDDEN {
        assert!(check_name(name).is_err(), "{name}");
    }
    for name in ["my-app", "electron-app", "react-desktop"] {
        assert!(check_name(name).is_ok(), "{name}");
    }
    let choice = find("electron-react", None).unwrap();
    assert!(choice.check_name("electron").is_err());
    assert!(choice.check_name("my-app").is_ok());
    // Only for Electron.
    let react = find("react", Some("none")).unwrap();
    assert!(react.check_name("electron").is_ok());
}

#[test]
fn asks_no_questions() {
    let choice = find("electron-react", None).unwrap();
    assert_eq!(
        choice.args("my-app"),
        ["my-app", "--template", "react-ts", "--skip"]
    );
    assert_eq!(
        choice.package().unwrap().name,
        "@quick-start/create-electron"
    );
}
