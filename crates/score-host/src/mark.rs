use std::fmt;
use std::fs::File;
use std::io::{self, BufReader, Read};
use std::path::Path;
use std::str::FromStr;

/// Tells one version of a file from another: its length, and a sum over every byte (FNV-1a).
///
/// It finds changes that programs make. Somebody who wants to hide one can.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Mark {
    length: u64,
    sum: u64,
}

impl Mark {
    const EMPTY: Self = Self {
        length: 0,
        sum: 0xcbf2_9ce4_8422_2325,
    };

    fn then(self, bytes: &[u8]) -> Self {
        Self {
            length: self.length + bytes.len() as u64,
            sum: bytes.iter().fold(self.sum, |sum, byte| {
                (sum ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3)
            }),
        }
    }

    pub fn of(bytes: &[u8]) -> Self {
        Self::EMPTY.then(bytes)
    }

    /// Of a file of any size.
    pub fn of_file(path: &Path) -> io::Result<Self> {
        let mut file = BufReader::new(File::open(path)?);
        let mut block = vec![0; 64 * 1024];
        let mut mark = Self::EMPTY;
        loop {
            let count = file.read(&mut block)?;
            if count == 0 {
                return Ok(mark);
            }
            mark = mark.then(block.get(..count).unwrap_or_default());
        }
    }
}

impl fmt::Display for Mark {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}-{:016x}", self.length, self.sum)
    }
}

impl FromStr for Mark {
    type Err = ();

    fn from_str(text: &str) -> Result<Self, ()> {
        let (length, sum) = text.split_once('-').ok_or(())?;
        Ok(Self {
            length: length.parse().map_err(|_| ())?,
            sum: u64::from_str_radix(sum, 16).map_err(|_| ())?,
        })
    }
}
