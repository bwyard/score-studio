use std::path::Path;

const ELSEWHERE: &str = "it is on another computer. Copy the file to this one first";
const NO_FOLDER: &str = "sound files are found from the folder of the song. Save the song first";
const NO_FILE: &str = "that is no file";

/// Check where a sound file is before anything touches it.
///
/// A song from somebody else must not make this computer call another one, which tells that one who is here. So it is
/// the form of the path that counts, and only a drive of this computer is allowed.
pub fn sound_path(path: &str) -> Result<&Path, String> {
    let path = Path::new(path);
    check_form(path)?;
    if path.metadata().is_ok_and(|about| !about.is_file()) {
        return Err(NO_FILE.into());
    }
    Ok(path)
}

#[cfg(windows)]
fn check_form(path: &Path) -> Result<(), String> {
    use std::path::{Component, Prefix};

    let mut parts = path.components();
    let Some(Component::Prefix(prefix)) = parts.next() else {
        return Err(NO_FOLDER.into());
    };
    if !matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)) {
        return Err(ELSEWHERE.into());
    }
    if !matches!(parts.next(), Some(Component::RootDir)) {
        return Err(NO_FOLDER.into());
    }
    if parts.any(|part| is_device(&part.as_os_str().to_string_lossy())) {
        return Err("that is the name of a device".into());
    }
    Ok(())
}

/// Windows has names that are a device in every folder, with any ending.
#[cfg(windows)]
fn is_device(name: &str) -> bool {
    let stem = name.split(['.', ':']).next().unwrap_or_default();
    let stem = stem.trim_end().to_uppercase();
    let is_port = |name: &str| {
        let number = stem.strip_prefix(name).unwrap_or_default();
        let mut digits = number.chars();
        digits
            .next()
            .is_some_and(|digit| digit.is_ascii_digit() || "\u{b9}\u{b2}\u{b3}".contains(digit))
            && digits.next().is_none()
    };
    ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&stem.as_str())
        || is_port("COM")
        || is_port("LPT")
}

#[cfg(not(windows))]
fn check_form(path: &Path) -> Result<(), String> {
    let text = path.to_string_lossy();
    // Such a song was written on Windows.
    if text.starts_with("//") || text.starts_with(r"\\") {
        return Err(ELSEWHERE.into());
    }
    if path.is_relative() {
        return Err(NO_FOLDER.into());
    }
    Ok(())
}
