//! Files are written beside the one they replace. A crash halfway leaves such a file, and then it is found again by a
//! note about it in a folder of our own. A name alone does not prove that a file is ours.

use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;
use tempfile::{Builder, NamedTempFile};

const START: &str = ".score-";
const END: &str = ".saving";

/// Nobody takes this long to write a song, so whoever wrote it is gone.
const OLD: Duration = Duration::from_hours(1);

/// A disk that was not there for this long does not come back.
const LOST: Duration = Duration::from_hours(90 * 24);

/// Write the whole file or nothing: a crash halfway leaves the old one as it was. `notes` is where to write down which
/// file it is. Without it, the file belongs in a folder of our own.
pub fn write(path: &Path, bytes: &[u8], notes: Option<&Path>) -> io::Result<()> {
    // Through a link, to the file it points at.
    let target = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    if fs::metadata(&target).is_ok_and(|about| about.permissions().readonly()) {
        return Err(io::ErrorKind::PermissionDenied.into());
    }
    let folder = target.parent().ok_or(io::ErrorKind::NotFound)?;
    // A name nobody has. When anything fails, the file goes with it.
    let beside = Builder::new()
        .prefix(START)
        .suffix(END)
        .make_in(folder, |path| File::create_new(path))?;
    // A song that cannot be saved is worse than a file that is left behind.
    let note = notes.and_then(|notes| note_down(notes, beside.path()).ok());
    let written = replace(&target, beside, bytes);
    if let Some(note) = note {
        let _ = fs::remove_file(note);
    }
    written
}

fn replace(target: &Path, mut beside: NamedTempFile, bytes: &[u8]) -> io::Result<()> {
    beside.write_all(bytes)?;
    beside.as_file().sync_all()?;
    if let Ok(about) = fs::metadata(target) {
        fs::set_permissions(beside.path(), about.permissions())?;
    }
    beside.persist(target)?;
    Ok(())
}

fn note_down(notes: &Path, beside: &Path) -> io::Result<PathBuf> {
    fs::create_dir_all(notes)?;
    let note = notes.join(beside.file_name().ok_or(io::ErrorKind::InvalidInput)?);
    fs::write(&note, beside.to_string_lossy().as_bytes())?;
    Ok(note)
}

/// Clear away what crashes left in `own`, a folder of our own, and beside the songs that `notes` tells of. A note about
/// a disk that never comes back goes in the end, and nothing but the note.
pub fn tidy(own: &Path, notes: &Path) {
    old_files(own).for_each(|path| {
        let _ = fs::remove_file(path);
    });
    old_files(notes).for_each(|note| {
        let Some(beside) = fs::read_to_string(&note).ok().map(PathBuf::from) else {
            return;
        };
        let is_ours = beside.file_name() == note.file_name();
        if !is_ours || clear(&beside) || is_old_file(&note, LOST) {
            let _ = fs::remove_file(note);
        }
    });
}

/// Files with a name as we give them, from long ago.
fn old_files(folder: &Path) -> impl Iterator<Item = PathBuf> {
    let is_ours = |path: &PathBuf| {
        path.file_name()
            .and_then(|name| name.to_str())
            .is_some_and(|name| name.starts_with(START) && name.ends_with(END))
    };
    fs::read_dir(folder)
        .into_iter()
        .flatten()
        .filter_map(|entry| Some(entry.ok()?.path()))
        .filter(is_ours)
        .filter(|path| is_old_file(path, OLD))
}

/// Not a link, and not a folder.
fn is_old_file(path: &Path, age: Duration) -> bool {
    fs::symlink_metadata(path).is_ok_and(|about| {
        about.is_file()
            && about
                .modified()
                .is_ok_and(|then| then.elapsed().is_ok_and(|since| since >= age))
    })
}

/// Whether the file that a note tells of is gone now. A disk that is not there can come back.
fn clear(beside: &Path) -> bool {
    if !beside.parent().is_some_and(Path::is_dir) {
        return false;
    }
    if is_old_file(beside, OLD) {
        let _ = fs::remove_file(beside);
    }
    matches!(fs::symlink_metadata(beside), Err(error) if error.kind() == io::ErrorKind::NotFound)
}
