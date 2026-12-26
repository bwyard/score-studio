use crate::messages::{KeptWork, LastSession, OpenedSong};
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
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
    /// It cannot be written.
    #[error("Could not save {name}: {reason}. Your changes are still here. Try Save as.")]
    Save {
        /// The file.
        name: String,
        /// Why.
        reason: String,
    },
    /// Somebody else wrote to it.
    #[error(
        "{0} was changed by another program. Save again to replace that version, or use Save as to keep both."
    )]
    Changed(String),
    /// The unsaved work cannot be kept.
    #[error("Could not keep a copy of your unsaved changes: {0}. Save the song to be safe.")]
    Keep(#[source] io::Error),
}

/// Where a song is written.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Where {
    /// To the file it came from.
    Here,
    /// To another file, which somebody chose.
    To(PathBuf),
}

/// The file of the song on the screen.
#[derive(Debug, Default)]
struct Current {
    path: Option<PathBuf>,
    /// What is in the file, as far as we know.
    known: Option<Vec<u8>>,
    /// How its lines end.
    is_windows: bool,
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
    let mut name = target.file_name().unwrap_or_default().to_os_string();
    name.push(".saving");
    let beside = target.with_file_name(name);
    let written = fs::File::create(&beside)
        .and_then(|mut file| file.write_all(bytes).and_then(|()| file.sync_all()))
        .and_then(|()| {
            if let Ok(about) = fs::metadata(&target) {
                fs::set_permissions(&beside, about.permissions())?;
            }
            fs::rename(&beside, &target)
        });
    if written.is_err() {
        let _ = fs::remove_file(&beside);
    }
    written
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

    /// Open a file that somebody chose.
    ///
    /// # Errors
    /// When it cannot be read, or is no text. The song on the screen stays the one it was.
    pub fn open(&self, path: PathBuf) -> Result<OpenedSong, FileError> {
        let bytes = read(&path)?;
        let text = text_of(&path, &bytes)?;
        let opened = song(&path, text);
        let is_windows = bytes.windows(2).any(|two| two == b"\r\n");
        *self.now() = Current {
            path: Some(path),
            known: Some(bytes),
            is_windows,
        };
        self.keep(&opened.name, None)?;
        Ok(opened)
    }

    /// Start a song that has no file.
    ///
    /// # Errors
    /// When what was kept of the last one cannot be cleared.
    pub fn start_new(&self) -> Result<(), FileError> {
        *self.now() = Current::default();
        match fs::remove_file(self.folder.join(KEPT)) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(FileError::Keep(error)),
            _ => Ok(()),
        }
    }

    /// Save the song on the screen.
    ///
    /// # Errors
    /// When the file cannot be written, or was changed by somebody else since. Saving again then replaces it.
    pub fn save(&self, text: &str, place: Where) -> Result<OpenedSong, FileError> {
        let mut now = self.now();
        let path = match (place, now.path.clone()) {
            (Where::To(path), _) => path,
            (Where::Here, Some(path)) => {
                Self::check_unchanged(&mut now, &path)?;
                path
            }
            (Where::Here, None) => {
                return Err(FileError::Save {
                    name: "the song".into(),
                    reason: "it has no file yet".into(),
                });
            }
        };
        let bytes = if now.is_windows {
            text.replace('\n', "\r\n").into_bytes()
        } else {
            text.as_bytes().to_vec()
        };
        write(&path, &bytes).map_err(|error| FileError::Save {
            name: name_of(&path),
            reason: reason_of(&error),
        })?;
        now.known = Some(bytes);
        now.path = Some(path.clone());
        drop(now);
        let saved = song(&path, text.into());
        // The song is safe in its file. That the copy could not be cleared is no reason to say that it is not.
        let _ = self.keep(&saved.name, None);
        Ok(saved)
    }

    fn check_unchanged(now: &mut Current, path: &Path) -> Result<(), FileError> {
        // A file that is gone is written again.
        let Ok(there) = read(path) else {
            return Ok(());
        };
        if now.known.as_ref() == Some(&there) {
            return Ok(());
        }
        now.known = Some(there);
        Err(FileError::Changed(name_of(path)))
    }

    /// Keep unsaved work, or with `None` only remember which song was on the screen.
    ///
    /// # Errors
    /// When the folder cannot be written to.
    pub fn keep(&self, name: &str, text: Option<String>) -> Result<(), FileError> {
        let path = self.now().path.clone();
        let kept = KeptWork {
            version: VERSION,
            name: path.is_none().then(|| name.to_string()),
            path: path.map(|path| path.to_string_lossy().into_owned()),
            text,
        };
        fs::create_dir_all(&self.folder)
            .and_then(|()| Ok(serde_json::to_vec(&kept)?))
            .and_then(|bytes| write(&self.folder.join(KEPT), &bytes))
            .map_err(FileError::Keep)
    }

    /// What was on the screen the last time, with the work that was not saved. `None` when there was nothing, or it
    /// cannot be read.
    pub fn last(&self) -> Option<LastSession> {
        let bytes = fs::read(self.folder.join(KEPT)).ok()?;
        let KeptWork {
            path, name, text, ..
        } = serde_json::from_slice(&bytes).ok()?;
        let Some(path) = path.map(PathBuf::from) else {
            let song = OpenedSong {
                name: name?,
                folder: None,
                text: text?,
            };
            return Some(LastSession { song, saved: None });
        };
        let Some(text) = text else {
            return Some(LastSession {
                song: self.open(path).ok()?,
                saved: None,
            });
        };
        let (known, saved) =
            match read(&path).and_then(|bytes| Ok((text_of(&path, &bytes)?, bytes))) {
                Ok((saved, bytes)) => (Some(bytes), saved),
                // The work is worth more than the file, which may be on a disk that is not there now.
                Err(_) => (None, String::new()),
            };
        let is_windows = known
            .as_ref()
            .is_some_and(|bytes| bytes.windows(2).any(|two| two == b"\r\n"));
        let song = song(&path, text);
        *self.now() = Current {
            path: Some(path),
            known,
            is_windows,
        };
        Some(LastSession {
            song,
            saved: Some(saved),
        })
    }
}
