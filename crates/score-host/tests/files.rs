//! Songs in files, and work that is not saved.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "a failure here is a failed test"
)]

use score_host::{FileError, Files, LastSession, Where};
use std::fs;
use std::path::PathBuf;
use tempfile::{TempDir, tempdir};

struct Desk {
    folder: TempDir,
    files: Files,
}

impl Desk {
    fn new() -> Self {
        let folder = tempdir().unwrap();
        let files = Files::new(folder.path().join("app"));
        Self { folder, files }
    }

    fn path(&self, name: &str) -> PathBuf {
        self.folder.path().join(name)
    }

    fn write(&self, name: &str, bytes: &[u8]) -> PathBuf {
        let path = self.path(name);
        fs::write(&path, bytes).unwrap();
        path
    }

    /// The app after it was closed or crashed.
    fn again(&self) -> Files {
        Files::new(self.folder.path().join("app"))
    }
}

fn text_and_saved(session: Option<LastSession>) -> (String, Option<String>) {
    let LastSession { song, saved } = session.unwrap();
    (song.text, saved)
}

#[test]
fn opens_a_song_and_saves_it_where_it_was() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"kick('x')\n");
    assert!(!desk.files.has_file());
    let song = desk.files.open(path.clone()).unwrap();
    assert_eq!(
        (song.name.as_str(), song.text.as_str()),
        ("set.js", "kick('x')\n")
    );
    assert_eq!(song.folder.as_deref(), desk.folder.path().to_str());
    assert!(desk.files.has_file());
    desk.files.save("hat('x')\n", Where::Here).unwrap();
    desk.files.save("hat('x*2')\n", Where::Here).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"hat('x*2')\n");
    let names: Vec<_> = fs::read_dir(desk.folder.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    assert_eq!(names.len(), 2, "nothing is left behind: {names:?}");
}

#[test]
fn saves_a_new_song_and_then_knows_its_file() {
    let desk = Desk::new();
    let path = desk.path("new.js");
    assert!(matches!(
        desk.files.save("a", Where::Here),
        Err(FileError::Save { .. })
    ));
    let song = desk.files.save("a", Where::To(path.clone())).unwrap();
    assert_eq!(song.name, "new.js");
    desk.files.save("b", Where::Here).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"b");
}

#[test]
fn keeps_the_line_ends_of_the_file() {
    let desk = Desk::new();
    let path = desk.write("windows.js", b"\xef\xbb\xbfone\r\ntwo\r\n");
    assert_eq!(desk.files.open(path.clone()).unwrap().text, "one\ntwo\n");
    desk.files.save("one\nthree\n", Where::Here).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"one\r\nthree\r\n");
}

#[test]
fn does_not_write_over_what_another_program_wrote_unless_asked_again() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"mine");
    desk.files.open(path.clone()).unwrap();
    fs::write(&path, b"theirs").unwrap();
    let problem = desk.files.save("mine, edited", Where::Here).unwrap_err();
    assert!(
        problem.to_string().contains("changed by another program"),
        "{problem}"
    );
    assert_eq!(fs::read(&path).unwrap(), b"theirs");
    desk.files.save("mine, edited", Where::Here).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"mine, edited");
}

#[test]
fn writes_a_file_again_that_was_deleted() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"mine");
    desk.files.open(path.clone()).unwrap();
    fs::remove_file(&path).unwrap();
    desk.files.save("still here", Where::Here).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"still here");
}

#[test]
fn a_file_that_cannot_be_written_keeps_its_text_and_is_explained() {
    let desk = Desk::new();
    let path = desk.write("locked.js", b"before");
    desk.files.open(path.clone()).unwrap();
    let mut permissions = fs::metadata(&path).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&path, permissions).unwrap();
    let problem = desk
        .files
        .save("after", Where::Here)
        .unwrap_err()
        .to_string();
    assert!(
        problem.contains("locked.js: you are not allowed to"),
        "{problem}"
    );
    assert!(problem.contains("Save as"), "{problem}");
    assert_eq!(fs::read(&path).unwrap(), b"before");

    let nowhere = desk.path("no such folder").join("song.js");
    let problem = desk.files.save("after", Where::To(nowhere)).unwrap_err();
    assert!(matches!(problem, FileError::Save { .. }), "{problem}");
    // It still belongs to the file it had.
    assert!(
        desk.files
            .save("after", Where::Here)
            .unwrap_err()
            .to_string()
            .contains("locked.js")
    );
}

#[test]
fn refuses_what_is_no_song_and_keeps_the_one_on_the_screen() {
    let desk = Desk::new();
    let mine = desk.write("mine.js", b"mine");
    desk.files.open(mine.clone()).unwrap();
    let said = |name: &str, bytes: &[u8]| {
        desk.files
            .open(desk.write(name, bytes))
            .unwrap_err()
            .to_string()
    };
    assert!(said("photo.js", b"\xff\xd8\xff").contains("not a text file"));
    assert!(said("zero.js", b"a\0b").contains("not a text file"));
    assert!(said("film.js", &vec![b'a'; 4 * 1024 * 1024 + 1]).contains("too big"));
    let gone = desk
        .files
        .open(desk.path("gone.js"))
        .unwrap_err()
        .to_string();
    assert_eq!(gone, "Could not open gone.js: it is not there any more.");
    desk.files.save("mine 2", Where::Here).unwrap();
    assert_eq!(fs::read(mine).unwrap(), b"mine 2");
}

#[test]
fn opens_a_huge_song() {
    let desk = Desk::new();
    let text = "// a comment\n".repeat(300_000);
    assert_eq!(
        desk.files
            .open(desk.write("huge.js", text.as_bytes()))
            .unwrap()
            .text
            .len(),
        text.len()
    );
}

#[test]
fn unsaved_work_is_back_after_a_crash() {
    let desk = Desk::new();
    assert!(desk.files.last().is_none(), "nobody was here before");
    let path = desk.write("set.js", b"saved\r\n");
    desk.files.open(path.clone()).unwrap();
    desk.files
        .keep("set.js", Some("not saved\n".into()))
        .unwrap();

    let again = desk.again();
    assert_eq!(
        text_and_saved(again.last()),
        ("not saved\n".into(), Some("saved\n".into()))
    );
    again.save("not saved\n", Where::Here).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"not saved\r\n");
    assert_eq!(
        text_and_saved(desk.again().last()),
        ("not saved\n".into(), None)
    );
}

#[test]
fn unsaved_work_without_a_file_is_back_too_and_goes_with_the_next_song() {
    let desk = Desk::new();
    desk.files.keep("new-song.js", Some("mine".into())).unwrap();
    let LastSession { song, saved } = desk.again().last().unwrap();
    assert_eq!(
        (song.name.as_str(), song.text.as_str(), song.folder, saved),
        ("new-song.js", "mine", None, None)
    );
    desk.files.start_new().unwrap();
    desk.files.start_new().unwrap();
    assert!(desk.again().last().is_none());
}

#[test]
fn unsaved_work_is_back_when_its_file_is_gone() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"saved");
    desk.files.open(path.clone()).unwrap();
    desk.files.keep("set.js", Some("mine".into())).unwrap();
    fs::remove_file(&path).unwrap();
    let again = desk.again();
    assert_eq!(
        text_and_saved(again.last()),
        ("mine".into(), Some(String::new()))
    );
    again.save("mine", Where::Here).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"mine");
}

#[test]
fn a_song_that_is_gone_or_a_broken_copy_is_no_reason_not_to_start() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"saved");
    desk.files.open(path.clone()).unwrap();
    fs::remove_file(path).unwrap();
    assert!(desk.again().last().is_none());
    fs::write(
        desk.folder.path().join("app").join("kept-work.json"),
        b"{ half",
    )
    .unwrap();
    assert!(desk.again().last().is_none());
}

#[test]
fn says_when_unsaved_work_cannot_be_kept() {
    let desk = Desk::new();
    let blocked = Files::new(desk.write("a file", b"").join("app"));
    let problem = blocked.keep("a", Some("b".into())).unwrap_err().to_string();
    assert!(problem.contains("Save the song to be safe"), "{problem}");
}
