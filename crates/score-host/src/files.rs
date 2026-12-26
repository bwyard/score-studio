use crate::mark::Mark;
use crate::messages::{KeptWork, LastSession, OpenedSong};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tempfile::Builder;
use thiserror::Error;

/// More than any song. It only keeps somebody from opening a film by mistake.
const MOST_BYTES: u64 = 4 * 1024 * 1024;
const KEPT: &str = "kept-work.json";
const VERSION: std::num::NonZeroU64 = std::num::NonZeroU64::MIN;

/// Why a file could not be opened or saved, and what to do about it.
#[derive(Debug, Error)]
pub enum FileError {
    /// It cannot be read.
    #[error("Could not open {name}: {reason}.")]
    Open {
        /// The file.
        name: String,
        /// Why.
        reason: String,
    },
    /// It is not a song.
    #[error("{0} is not a text file, so it cannot be a song.")]
    NotText(String),
    /// It is far too long.
    #[error("{0} is too big for a song. The most is 4 MB.")]
    TooBig(String),
    /// The song is so long that it could not be opened again.
    #[error("This song is too big to save. The most is 4 MB. Your changes are still here.")]
    TooLong,
    /// It cannot be written.
    #[error("Could not save {name}: {reason}. Your changes are still here. Try Save as.")]
    Save {
        /// The file.
        name: String,
        /// Why.
        reason: String,
    },
    /// Somebody else wrote to it.
    #[error("{0} was changed by another program.")]
    Changed(String),
    /// The unsaved work cannot be kept.
    #[error("Could not keep a copy of your unsaved changes: {0}. Save the song to be safe.")]
    Keep(#[source] io::Error),
}

/// Where a song is written.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Where {
    /// To the file it came from, if that is still as we know it.
    Here,
    /// To the file it came from, over the version of another program that [`FileError::Changed`] was about.
    Over,
    /// To another file, which somebody chose.
    To(PathBuf),
}

/// When the window asked for something. Calls can arrive in another order than they were made in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Moment {
    /// The song that was on the screen. The window chooses a number for each.
    pub song: u32,
    /// Goes up with every call.
    pub turn: u32,
}

/// The song on the screen and its file.
#[derive(Debug, Default)]
struct Current {
    /// The number the window gave it.
    song: u32,
    path: Option<PathBuf>,
    /// What is in the file, as far as we know.
    known: Option<Mark>,
    /// The version of another program that somebody was asked about.
    asked: Option<Mark>,
    /// How its lines end.
    is_windows: bool,
    /// The last call that was about unsaved work, and that work.
    turn: u32,
    unsaved: Option<String>,
}

/// The songs of somebody, and the work that is not saved yet.
///
/// It alone knows paths. The window only gets names, so whatever runs there cannot ask for another file.
#[derive(Debug)]
pub struct Files {
    folder: PathBuf,
    now: Mutex<Current>,
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .map_or_else(String::new, |name| name.to_string_lossy().into_owned())
}

fn reason_of(error: &io::Error) -> String {
    match error.kind() {
        io::ErrorKind::NotFound => "it is not there any more".into(),
        io::ErrorKind::PermissionDenied => "you are not allowed to".into(),
        io::ErrorKind::StorageFull => "the disk is full".into(),
        io::ErrorKind::ReadOnlyFilesystem => "that disk can only be read".into(),
        _ => error.to_string(),
    }
}

fn has_windows_lines(bytes: &[u8]) -> bool {
    bytes.windows(2).any(|two| two == b"\r\n")
}

fn read(path: &Path) -> Result<Vec<u8>, FileError> {
    let cannot = |error: &io::Error| FileError::Open {
        name: name_of(path),
        reason: reason_of(error),
    };
    let file = fs::File::open(path).map_err(|error| cannot(&error))?;
    let mut bytes = Vec::new();
    file.take(MOST_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|error| cannot(&error))?;
    if bytes.len() as u64 > MOST_BYTES {
        return Err(FileError::TooBig(name_of(path)));
    }
    Ok(bytes)
}

/// The text as the editor has it: without a mark at the start, and with one kind of line end.
fn text_of(path: &Path, bytes: &[u8]) -> Result<String, FileError> {
    let text = std::str::from_utf8(bytes).map_err(|_| FileError::NotText(name_of(path)))?;
    if text.contains('\0') {
        return Err(FileError::NotText(name_of(path)));
    }
    Ok(text
        .trim_start_matches('\u{feff}')
        .replace("\r\n", "\n")
        .replace('\r', "\n"))
}

/// Write the whole file or nothing: a crash halfway leaves the old one as it was.
fn write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    // Through a link, to the file it points at.
    let target = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    if fs::metadata(&target).is_ok_and(|about| about.permissions().readonly()) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    let folder = target.parent().ok_or(io::ErrorKind::NotFound)?;
    // A name nobody has. When anything fails, the file goes with it.
    let mut beside = new_file().tempfile_in(folder)?;
    beside.write_all(bytes)?;
    beside.as_file().sync_all()?;
    if let Ok(about) = fs::metadata(&target) {
        fs::set_permissions(beside.path(), about.permissions())?;
    }
    beside.persist(&target)?;
    Ok(())
}

/// A file as any other program makes it, where the rest of the computer may read it.
fn new_file() -> Builder<'static, 'static> {
    let mut file = Builder::new();
    file.prefix(".score-").suffix(".saving");
    #[cfg(unix)]
    file.permissions(std::os::unix::fs::PermissionsExt::from_mode(0o666));
    file
}

fn song(path: &Path, text: String) -> OpenedSong {
    OpenedSong {
        name: name_of(path),
        folder: path
            .parent()
            .map(|folder| folder.to_string_lossy().into_owned()),
        text,
    }
}

impl Files {
    /// `folder` is where unsaved work is kept.
    #[must_use]
    pub fn new(folder: PathBuf) -> Self {
        Self {
            folder,
            now: Mutex::default(),
        }
    }

    fn now(&self) -> MutexGuard<'_, Current> {
        self.now.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whether the song on the screen has a file.
    pub fn has_file(&self) -> bool {
        self.now().path.is_some()
    }

    /// Open a file that somebody chose. The window calls it `number` from now on.
    ///
    /// # Errors
    /// When it cannot be read, or is no text. The song on the screen stays the one it was.
    pub fn open(&self, path: PathBuf, number: u32) -> Result<OpenedSong, FileError> {
        let bytes = read(&path)?;
        let text = text_of(&path, &bytes)?;
        let opened = song(&path, text);
        let mut now = self.now();
        *now = Current {
            song: number,
            path: Some(path),
            known: Some(Mark::of(&bytes)),
            is_windows: has_windows_lines(&bytes),
            ..Current::default()
        };
        // Only for the next start. It is no reason not to open a song.
        let _ = self.remember(&now, &opened.name);
        Ok(opened)
    }

    /// Start a song that has no file.
    ///
    /// # Errors
    /// When what was kept of the last one cannot be cleared. That stays the song on the screen then.
    pub fn start_new(&self, number: u32) -> Result<(), FileError> {
        let mut now = self.now();
        match fs::remove_file(self.folder.join(KEPT)) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => {
                return Err(FileError::Keep(error));
            }
            _ => {}
        }
        *now = Current {
            song: number,
            ..Current::default()
        };
        Ok(())
    }

    /// Save the song on the screen.
    ///
    /// # Errors
    /// When the file cannot be written, or is another than we know: somebody has to say what happens to that.
    pub fn save(&self, text: &str, place: Where, turn: u32) -> Result<OpenedSong, FileError> {
        let mut now = self.now();
        let path = Self::path_for(&mut now, place)?;
        let bytes = if now.is_windows {
            text.replace('\n', "\r\n").into_bytes()
        } else {
            text.as_bytes().to_vec()
        };
        if bytes.len() as u64 > MOST_BYTES {
            return Err(FileError::TooLong);
        }
        write(&path, &bytes).map_err(|error| cannot_save(&path, &error))?;
        now.known = Some(Mark::of(&bytes));
        now.asked = None;
        now.path = Some(path.clone());
        // Somebody may have typed since, and that is not in the file.
        if turn >= now.turn {
            now.turn = turn;
            now.unsaved = None;
        }
        let saved = song(&path, text.into());
        // The song is safe in its file. That the copy could not be cleared is no reason to say that it is not.
        let _ = self.remember(&now, &saved.name);
        Ok(saved)
    }

    fn path_for(now: &mut Current, place: Where) -> Result<PathBuf, FileError> {
        if let Where::To(path) = place {
            return Ok(path);
        }
        let Some(path) = now.path.clone() else {
            return Err(FileError::Save {
                name: "the song".into(),
                reason: "it has no file yet".into(),
            });
        };
        let there = match Mark::of_file(&path) {
            Ok(mark) => mark,
            // A file that is gone is written again.
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(path),
            Err(error) => return Err(cannot_save(&path, &error)),
        };
        let expected = if place == Where::Over {
            now.asked
        } else {
            now.known
        };
        if expected == Some(there) {
            return Ok(path);
        }
        now.asked = Some(there);
        Err(FileError::Changed(name_of(&path)))
    }

    /// Keep unsaved work, or with `None` only remember which song was on the screen. A call that arrives after a newer
    /// one, or after its song has gone, changes nothing.
    ///
    /// # Errors
    /// When the folder cannot be written to.
    pub fn keep(&self, name: &str, text: Option<String>, when: Moment) -> Result<(), FileError> {
        let mut now = self.now();
        if when.song != now.song || when.turn < now.turn {
            return Ok(());
        }
        now.turn = when.turn;
        now.unsaved = text;
        self.remember(&now, name)
    }

    /// Write down what is on the screen. The caller holds the lock until that is done.
    fn remember(&self, now: &Current, name: &str) -> Result<(), FileError> {
        let path = now.path.as_ref();
        let kept = KeptWork {
            version: VERSION,
            name: path.is_none().then(|| name.to_string()),
            path: path.map(|path| path.to_string_lossy().into_owned()),
            known: now.known.map(|mark| mark.to_string()),
            text: now.unsaved.clone(),
        };
        fs::create_dir_all(&self.folder)
            .and_then(|()| Ok(serde_json::to_vec(&kept)?))
            .and_then(|bytes| write(&self.folder.join(KEPT), &bytes))
            .map_err(FileError::Keep)
    }

    /// What was on the screen the last time, with the work that was not saved. `None` when there was nothing, or it
    /// cannot be read. The window calls the song `number` from now on.
    pub fn last(&self, number: u32) -> Option<LastSession> {
        *self.now() = Current {
            song: number,
            ..Current::default()
        };
        let bytes = fs::read(self.folder.join(KEPT)).ok()?;
        let KeptWork {
            path,
            name,
            text,
            known,
            ..
        } = serde_json::from_slice(&bytes).ok()?;
        let Some(path) = path.map(PathBuf::from) else {
            let text = text?;
            self.now().unsaved = Some(text.clone());
            let song = OpenedSong {
                name: name?,
                folder: None,
                text,
            };
            return Some(LastSession { song, saved: None });
        };
        let Some(text) = text else {
            return Some(LastSession {
                song: self.open(path, number).ok()?,
                saved: None,
            });
        };
        // The work is worth more than the file, which may be on a disk that is not there now.
        let bytes = read(&path).unwrap_or_default();
        let saved = text_of(&path, &bytes).unwrap_or_default();
        let song = song(&path, text.clone());
        *self.now() = Current {
            song: number,
            path: Some(path),
            // Not what is there now: it may have changed since.
            known: known.and_then(|mark| mark.parse().ok()),
            is_windows: has_windows_lines(&bytes),
            unsaved: Some(text),
            ..Current::default()
        };
        Some(LastSession {
            song,
            saved: Some(saved),
        })
    }
}

fn cannot_save(path: &Path, error: &io::Error) -> FileError {
    FileError::Save {
        name: name_of(path),
        reason: reason_of(error),
    }
}
