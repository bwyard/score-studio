//! Songs in files, and work that is not saved.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "a failure here is a failed test"
)]

use score_host::{FileError, Files, LastSession, Moment, OpenedSong, Saving, Where};
use serde_json::json;
use std::fs;
use std::path::PathBuf;
use tempfile::{TempDir, tempdir};

/// What the window calls the song.
const SONG: u32 = 7;

fn first() -> Moment {
    at(0)
}

fn at(turn: u32) -> Moment {
    Moment { song: SONG, turn }
}

struct Desk {
    folder: TempDir,
    files: Files,
}

impl Desk {
    fn new() -> Self {
        let folder = tempdir().unwrap();
        let files = Files::new(folder.path().join("app"));
        assert!(files.last(SONG).is_none(), "nobody was here before");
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

    fn open(&self, path: PathBuf) -> Result<OpenedSong, FileError> {
        self.files.open(path, SONG)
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
    let song = desk.open(path.clone()).unwrap();
    assert_eq!(
        (song.name.as_str(), song.text.as_str()),
        ("set.js", "kick('x')\n")
    );
    assert_eq!(song.folder.as_deref(), desk.folder.path().to_str());
    assert!(desk.files.has_file());
    desk.files.save("hat('x')\n", Where::Here, 0).unwrap();
    desk.files.save("hat('x*2')\n", Where::Here, 0).unwrap();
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
        desk.files.save("a", Where::Here, 0),
        Err(FileError::Save { .. })
    ));
    let song = desk.files.save("a", Where::To(path.clone()), 0).unwrap();
    assert_eq!(song.name, "new.js");
    desk.files.save("b", Where::Here, 0).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"b");
}

#[test]
fn keeps_the_line_ends_of_the_file() {
    let desk = Desk::new();
    let path = desk.write("windows.js", b"\xef\xbb\xbfone\r\ntwo\r\n");
    assert_eq!(desk.open(path.clone()).unwrap().text, "one\ntwo\n");
    desk.files.save("one\nthree\n", Where::Here, 0).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"\xef\xbb\xbfone\r\nthree\r\n");
    // Also after the app was closed with unsaved work.
    desk.files
        .keep("windows.js", Some("four\n".into()), at(1))
        .unwrap();
    let later = desk.again();
    assert_eq!(later.last(SONG).unwrap().song.text, "four\n");
    later.save("four\n", Where::Here, 2).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"\xef\xbb\xbffour\r\n");
    let plain = desk.write("plain.js", b"one\n");
    desk.open(plain.clone()).unwrap();
    desk.files.save("two\n", Where::Here, 0).unwrap();
    assert_eq!(fs::read(plain).unwrap(), b"two\n");
}

/// A file from two hours ago, or from now.
fn left_behind(path: &std::path::Path, bytes: &[u8], is_old: bool) {
    fs::write(path, bytes).unwrap();
    made_before(path, if is_old { 2 } else { 0 });
}

fn made_before(path: &std::path::Path, hours: u64) {
    let then = std::time::SystemTime::now() - std::time::Duration::from_secs(hours * 60 * 60);
    fs::File::options()
        .write(true)
        .open(path)
        .unwrap()
        .set_modified(then)
        .unwrap();
}

#[test]
fn clears_away_what_a_crash_left_and_nothing_of_anybody_else() {
    let desk = Desk::new();
    let notes = desk.path("app").join("saving");
    fs::create_dir_all(&notes).unwrap();
    // What there is when the app stops halfway: the file, and a note that tells where it is.
    let crash = |name: &str, is_old: bool| {
        let path = desk.path(name);
        left_behind(&path, b"half", is_old);
        left_behind(&notes.join(name), path.to_str().unwrap().as_bytes(), is_old);
        path
    };
    let ours = crash(".score-old.saving", true);
    let busy = crash(".score-new.saving", false);
    let gone = crash(".score-gone.saving", true);
    fs::remove_file(gone).unwrap();
    let unknown = desk.path(".score-unknown.saving");
    left_behind(&unknown, b"theirs", true);
    let song = desk.path("song.js");
    left_behind(&song, b"theirs", true);
    left_behind(
        &notes.join(".score-wrong.saving"),
        song.to_str().unwrap().as_bytes(),
        true,
    );
    let away = desk.path("no such disk").join(".score-away.saving");
    left_behind(
        &notes.join(".score-away.saving"),
        away.to_str().unwrap().as_bytes(),
        true,
    );
    let lost = desk.path("no such disk").join(".score-lost.saving");
    left_behind(
        &notes.join(".score-lost.saving"),
        lost.to_str().unwrap().as_bytes(),
        true,
    );
    made_before(&notes.join(".score-lost.saving"), 91 * 24);
    let own = desk.path("app").join(".score-kept.saving");
    left_behind(&own, b"half", true);

    desk.files.tidy();
    let is_there = [&ours, &own, &busy, &unknown, &song].map(|path| path.exists());
    assert_eq!(is_there, [false, false, true, true, true]);
    let mut left: Vec<_> = fs::read_dir(notes)
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    left.sort();
    assert_eq!(left, [".score-away.saving", ".score-new.saving"]);
}

#[test]
fn a_save_takes_its_note_away_again() {
    let desk = Desk::new();
    desk.files
        .save("a", Where::To(desk.path("a.js")), 0)
        .unwrap();
    assert!(
        desk.files
            .save("b", Where::To(desk.path("app")), 0)
            .is_err()
    );
    let notes = fs::read_dir(desk.path("app").join("saving")).unwrap();
    assert_eq!(notes.count(), 0);
}

#[test]
fn does_not_write_over_what_another_program_wrote_unless_somebody_says_so() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"mine");
    desk.open(path.clone()).unwrap();
    fs::write(&path, b"theirs").unwrap();
    let problem = desk.files.save("mine, edited", Where::Here, 0).unwrap_err();
    assert!(
        problem.to_string().contains("changed by another program"),
        "{problem}"
    );
    // Somebody who presses the key again has not read the question.
    let again = desk.files.save("mine, edited", Where::Here, 0);
    assert!(matches!(again, Err(FileError::Changed(_))));
    assert_eq!(fs::read(&path).unwrap(), b"theirs");
    // The answer is only about the version they were asked about.
    fs::write(&path, b"theirs, again").unwrap();
    let other = desk.files.save("mine, edited", Where::Over, 0);
    assert!(matches!(other, Err(FileError::Changed(_))));
    desk.files.save("mine, edited", Where::Over, 0).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"mine, edited");
    desk.files.save("mine, more", Where::Here, 0).unwrap();
}

#[test]
fn writes_a_file_again_that_was_deleted() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"mine");
    desk.open(path.clone()).unwrap();
    fs::remove_file(&path).unwrap();
    desk.files.save("still here", Where::Here, 0).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"still here");
}

#[test]
fn a_file_that_cannot_be_written_keeps_its_text_and_is_explained() {
    let desk = Desk::new();
    let path = desk.write("locked.js", b"before");
    desk.open(path.clone()).unwrap();
    let mut permissions = fs::metadata(&path).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&path, permissions).unwrap();
    // Every system notes when something was put in a folder, or taken out.
    let touched = || {
        fs::metadata(desk.folder.path())
            .unwrap()
            .modified()
            .unwrap()
    };
    let before = touched();
    std::thread::sleep(std::time::Duration::from_millis(50));
    let problem = desk
        .files
        .save("after", Where::Here, 0)
        .unwrap_err()
        .to_string();
    assert!(
        problem.contains("locked.js: you are not allowed to"),
        "{problem}"
    );
    assert!(problem.contains("Save as"), "{problem}");
    assert_eq!(fs::read(&path).unwrap(), b"before");
    assert_eq!(touched(), before, "nobody tried to write");

    let nowhere = desk.path("no such folder").join("song.js");
    let problem = desk.files.save("after", Where::To(nowhere), 0).unwrap_err();
    assert!(matches!(problem, FileError::Save { .. }), "{problem}");
    // It still belongs to the file it had.
    assert!(
        desk.files
            .save("after", Where::Here, 0)
            .unwrap_err()
            .to_string()
            .contains("locked.js")
    );
}

#[test]
fn refuses_what_is_no_song_and_keeps_the_one_on_the_screen() {
    let desk = Desk::new();
    let mine = desk.write("mine.js", b"mine");
    desk.open(mine.clone()).unwrap();
    let said =
        |name: &str, bytes: &[u8]| desk.open(desk.write(name, bytes)).unwrap_err().to_string();
    assert!(said("photo.js", b"\xff\xd8\xff").contains("not a text file"));
    assert!(said("zero.js", b"a\0b").contains("not a text file"));
    assert!(said("film.js", &vec![b'a'; 4 * 1024 * 1024 + 1]).contains("too big"));
    let gone = desk.open(desk.path("gone.js")).unwrap_err().to_string();
    assert_eq!(gone, "Could not open gone.js: it is not there any more.");
    desk.files.save("mine 2", Where::Here, 0).unwrap();
    assert_eq!(fs::read(mine).unwrap(), b"mine 2");
}

#[test]
fn opens_a_huge_song() {
    let desk = Desk::new();
    let text = "// a comment\n".repeat(300_000);
    assert_eq!(
        desk.open(desk.write("huge.js", text.as_bytes()))
            .unwrap()
            .text
            .len(),
        text.len()
    );
}

#[test]
fn unsaved_work_is_back_after_a_crash() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"saved\r\n");
    desk.open(path.clone()).unwrap();
    desk.files
        .keep("set.js", Some("not saved\n".into()), first())
        .unwrap();

    let again = desk.again();
    assert_eq!(
        text_and_saved(again.last(SONG)),
        ("not saved\n".into(), Some("saved\n".into()))
    );
    again.save("not saved\n", Where::Here, 0).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"not saved\r\n");
    assert_eq!(
        text_and_saved(desk.again().last(SONG)),
        ("not saved\n".into(), None)
    );
}

#[test]
fn unsaved_work_without_a_file_is_back_too_and_goes_with_the_next_song() {
    let desk = Desk::new();
    desk.files
        .keep("new-song.js", Some("mine".into()), first())
        .unwrap();
    let LastSession { song, saved } = desk.again().last(SONG).unwrap();
    assert_eq!(
        (song.name.as_str(), song.text.as_str(), song.folder, saved),
        ("new-song.js", "mine", None, None)
    );
    desk.files.start_new(SONG).unwrap();
    desk.files.start_new(SONG).unwrap();
    assert!(desk.again().last(SONG).is_none());
}

#[test]
fn unsaved_work_is_back_when_its_file_is_gone() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"saved");
    desk.open(path.clone()).unwrap();
    desk.files
        .keep("set.js", Some("mine".into()), first())
        .unwrap();
    fs::remove_file(&path).unwrap();
    let again = desk.again();
    assert_eq!(
        text_and_saved(again.last(SONG)),
        ("mine".into(), Some(String::new()))
    );
    again.save("mine", Where::Here, 0).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"mine");
}

#[test]
fn a_song_that_is_gone_or_a_broken_copy_is_no_reason_not_to_start() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"saved");
    desk.open(path.clone()).unwrap();
    fs::remove_file(path).unwrap();
    assert!(desk.again().last(SONG).is_none());
    fs::write(
        desk.folder.path().join("app").join("kept-work.json"),
        b"{ half",
    )
    .unwrap();
    assert!(desk.again().last(SONG).is_none());
}

#[test]
fn says_when_unsaved_work_cannot_be_kept() {
    let desk = Desk::new();
    let blocked = Files::new(desk.write("a file", b"").join("app"));
    blocked.last(SONG);
    let problem = blocked
        .keep("a", Some("b".into()), first())
        .unwrap_err()
        .to_string();
    assert!(problem.contains("Save the song to be safe"), "{problem}");
}

#[test]
fn does_not_write_over_a_file_that_changed_while_the_app_was_closed() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"saved");
    desk.open(path.clone()).unwrap();
    desk.files
        .keep("set.js", Some("mine".into()), first())
        .unwrap();
    fs::write(&path, b"theirs").unwrap();
    let again = desk.again();
    assert_eq!(
        text_and_saved(again.last(SONG)),
        ("mine".into(), Some("theirs".into()))
    );
    // It is kept once more before somebody saves, and still knows.
    again
        .keep("set.js", Some("mine 2".into()), first())
        .unwrap();
    let later = desk.again();
    later.last(SONG).unwrap();
    let problem = later.save("mine 2", Where::Here, 0).unwrap_err();
    assert!(matches!(problem, FileError::Changed(_)), "{problem}");
    assert_eq!(fs::read(path).unwrap(), b"theirs");
}

#[test]
fn a_file_that_grew_too_big_to_open_is_not_a_file_that_is_gone() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"mine");
    desk.open(path.clone()).unwrap();
    fs::write(&path, vec![b'a'; TOO_BIG]).unwrap();
    let problem = desk.files.save("mine", Where::Here, 0).unwrap_err();
    assert!(matches!(problem, FileError::Changed(_)), "{problem}");
    assert_eq!(fs::metadata(path).unwrap().len(), TOO_BIG as u64);
}

const TOO_BIG: usize = 4 * 1024 * 1024 + 1;

#[test]
fn does_not_save_what_it_could_not_open_again() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"mine\r\n");
    desk.open(path.clone()).unwrap();
    // Each line end is one more in this file.
    let text = "a\n".repeat(TOO_BIG / 3 + 1);
    let problem = desk.files.save(&text, Where::Here, 0).unwrap_err();
    assert!(
        problem.to_string().contains("The most is 4 MB"),
        "{problem}"
    );
    assert_eq!(fs::read(path).unwrap(), b"mine\r\n");
}

#[test]
fn writes_beside_the_file_and_leaves_nobody_elses_file_there() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"before");
    let other = desk.write("set.js.saving", b"precious");
    // Another name for the same bytes, which stay as they are when the file is replaced as a whole.
    let same = desk.path("same.js");
    fs::hard_link(&path, &same).unwrap();
    desk.open(path.clone()).unwrap();
    desk.files.save("after", Where::Here, 0).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"after");
    assert_eq!(fs::read(same).unwrap(), b"before");
    assert_eq!(fs::read(other).unwrap(), b"precious");
}

#[test]
fn a_save_that_fails_leaves_nothing_behind() {
    let desk = Desk::new();
    let folder = desk.path("a folder");
    fs::create_dir(&folder).unwrap();
    fs::write(folder.join("inside"), b"").unwrap();
    assert!(desk.files.save("text", Where::To(folder), 0).is_err());
    let mut names: Vec<_> = fs::read_dir(desk.folder.path())
        .unwrap()
        .map(|entry| entry.unwrap().file_name())
        .collect();
    names.sort();
    assert_eq!(names, ["a folder", "app"]);
}

#[test]
fn keeps_the_newest_work_whatever_arrives_last() {
    let desk = Desk::new();
    let texts = |turn: u32| format!("{turn} {}", "x".repeat(100_000));
    for round in 0..20 {
        let turns = [round * 3 + 2, round * 3, round * 3 + 1];
        std::thread::scope(|threads| {
            for turn in turns {
                let (files, text) = (&desk.files, texts(turn));
                threads.spawn(move || files.keep("a.js", Some(text), at(turn)).unwrap());
            }
        });
        let LastSession { song, .. } = desk.again().last(SONG).unwrap();
        assert_eq!(song.text, texts(round * 3 + 2));
    }
}

#[test]
fn work_on_a_song_that_is_gone_is_not_kept_for_the_next_one() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"saved");
    desk.files.open(path, SONG + 1).unwrap();
    desk.files
        .keep("old.js", Some("old".into()), at(9))
        .unwrap();
    assert_eq!(
        text_and_saved(desk.again().last(SONG)),
        ("saved".into(), None)
    );
}

#[test]
fn what_was_typed_while_it_was_saved_is_still_kept() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"saved");
    desk.open(path).unwrap();
    desk.files
        .keep("set.js", Some("one two".into()), at(2))
        .unwrap();
    desk.files.save("one", Where::Here, 1).unwrap();
    // One that was made before the save, and arrives after it.
    desk.files
        .keep("set.js", Some("o".into()), first())
        .unwrap();
    let again = desk.again();
    assert_eq!(
        text_and_saved(again.last(SONG)),
        ("one two".into(), Some("one".into()))
    );
    again.save("one two", Where::Here, 3).unwrap();
}

#[test]
fn a_new_song_that_cannot_be_started_leaves_the_old_one_there() {
    let desk = Desk::new();
    let path = desk.write("set.js", b"saved");
    desk.open(path.clone()).unwrap();
    let kept = desk.path("app").join("kept-work.json");
    fs::remove_file(&kept).unwrap();
    fs::create_dir(&kept).unwrap();
    assert!(desk.files.start_new(SONG + 1).is_err());
    desk.files.save("more", Where::Here, 0).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"more");
}

#[test]
fn what_came_of_saving_reads_as_the_schema_says() {
    let desk = Desk::new();
    let song = desk
        .files
        .save("a", Where::To(desk.path("a.js")), 0)
        .unwrap();
    let said = |saving: Saving| serde_json::to_value(saving).unwrap();
    assert_eq!(
        said(Saving::Saved(song.clone())),
        json!({ "type": "saved", "song": song })
    );
    assert_eq!(said(Saving::Changed), json!({ "type": "changed" }));
}
