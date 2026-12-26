use crate::convert::narrow;
use prime_osc::AdsrParams;
use serde_json::{Map, Value};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::ops::RangeInclusive;

/// Names of the settings an instrument has asked for.
pub type Asked = RefCell<BTreeSet<String>>;

/// What each setting can be, by its full name.
pub type Takes = RefCell<BTreeMap<String, Listed>>;

/// What a setting can be, and what it is when a song says nothing.
#[derive(Clone, Debug, PartialEq)]
#[non_exhaustive]
pub struct Listed {
    /// What it can be.
    pub accepts: Accepts,
    /// What it is when nobody sets it. None when that cannot be said as a number or a word: then the instrument decides,
    /// such as a `sample` without a `decay`, which goes on at its level.
    pub usual: Option<Usual>,
}

/// What a setting is when nobody sets it.
#[derive(Clone, Debug, PartialEq)]
#[non_exhaustive]
pub enum Usual {
    /// A number.
    Number(f32),
    /// One of the words.
    Word(String),
    /// On or off.
    Switch(bool),
}

/// What a setting can be.
#[derive(Clone, Debug, PartialEq)]
#[non_exhaustive]
pub enum Accepts {
    /// A number from the first to the last. One outside counts as the nearest of those.
    Number(RangeInclusive<f32>),
    /// A whole number from the first to the last. One in between counts as the nearest.
    Whole(RangeInclusive<f32>),
    /// One of these numbers. One in between counts as the one below it.
    Numbers(Vec<f32>),
    /// One of these words.
    Words(Vec<String>),
    /// On or off.
    Switch,
    /// Nothing by itself. Its settings have a dot in their name, as in `filter.frequency`.
    Group,
}

impl fmt::Display for Accepts {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Number(range) => write!(f, "a number from {} to {}", range.start(), range.end()),
            Self::Whole(range) => write!(
                f,
                "a whole number from {} to {}",
                range.start(),
                range.end()
            ),
            Self::Numbers(numbers) => {
                let numbers: Vec<String> = numbers.iter().map(f32::to_string).collect();
                write!(f, "{}", numbers.join(" or "))
            }
            Self::Words(words) => write!(f, "'{}'", words.join("' or '")),
            Self::Switch => write!(f, "true or false"),
            Self::Group => write!(f, "a group, whose settings have a dot in their name"),
        }
    }
}

/// Instrument settings as the song wrote them.
#[derive(Clone, Copy, Debug)]
pub struct Params<'a> {
    values: Option<&'a Map<String, Value>>,
    asked: Option<&'a Asked>,
    takes: Option<&'a Takes>,
    /// Name of the group these settings are in, and of the one around it.
    group: Option<&'a str>,
    outer: Option<&'a str>,
    /// Whether a used setting is noted by its full name. The engine leaves out the group around its group.
    is_full: bool,
}

impl<'a> Params<'a> {
    /// The settings of one instrument or effect.
    #[must_use]
    pub fn new(params: &'a Map<String, Value>) -> Self {
        Self {
            values: Some(params),
            asked: None,
            takes: None,
            group: None,
            outer: None,
            is_full: false,
        }
    }

    /// Note every setting that is asked for in `asked`, to find the ones nothing uses.
    pub fn noting(params: &'a Map<String, Value>, asked: &'a Asked) -> Self {
        Self {
            asked: Some(asked),
            ..Self::new(params)
        }
    }

    /// The same, by full names.
    pub fn noting_in_full(params: &'a Map<String, Value>, asked: &'a Asked) -> Self {
        Self {
            is_full: true,
            ..Self::noting(params, asked)
        }
    }

    /// Note what every setting that is asked for can be.
    pub fn listing(params: &'a Map<String, Value>, takes: &'a Takes) -> Self {
        Self {
            takes: Some(takes),
            ..Self::new(params)
        }
    }

    fn path(self, name: &str, outer: Option<&str>) -> String {
        let path: Vec<&str> = [outer, self.group, Some(name)]
            .into_iter()
            .flatten()
            .collect();
        path.join(".")
    }

    fn list(self, name: &str, usual: Option<Usual>, what: impl FnOnce() -> Accepts) {
        if let Some(takes) = self.takes {
            takes.borrow_mut().insert(
                self.path(name, self.outer),
                Listed {
                    accepts: what(),
                    usual,
                },
            );
        }
    }

    fn note(self, name: &str) {
        if let Some(asked) = self.asked {
            let outer = self.outer.filter(|_| self.is_full);
            asked.borrow_mut().insert(self.path(name, outer));
        }
    }

    fn value(self, name: &str) -> Option<&'a Value> {
        self.values.and_then(|params| params.get(name))
    }

    /// A setting, if `read` can make sense of its value. One it cannot counts as a setting nothing uses.
    fn get<T>(self, name: &str, read: impl Fn(&'a Value) -> Option<T>) -> Option<T> {
        let found = self.value(name).and_then(read);
        if found.is_some() {
            self.note(name);
        }
        found
    }

    /// True when the song sets it.
    #[must_use]
    pub fn has(self, name: &str) -> bool {
        self.value(name).is_some_and(|value| !value.is_null())
    }

    /// A number kept within `range`, or `None` when the song does not set it.
    #[must_use]
    pub fn number(self, name: &str, range: RangeInclusive<f32>) -> Option<f32> {
        self.ranged(name, None, range)
    }

    /// The same, for a setting that is as if it were `usual` when it is not set.
    #[must_use]
    pub fn number_like(self, name: &str, range: RangeInclusive<f32>, usual: f32) -> Option<f32> {
        self.ranged(name, Some(usual), range)
    }

    /// A number kept within `range`, or `usual` when the song does not set it.
    #[must_use]
    pub fn number_or(self, name: &str, range: RangeInclusive<f32>, usual: f32) -> f32 {
        self.ranged(name, Some(usual), range).unwrap_or(usual)
    }

    fn ranged(self, name: &str, usual: Option<f32>, range: RangeInclusive<f32>) -> Option<f32> {
        self.list(name, usual.map(Usual::Number), || {
            Accepts::Number(range.clone())
        });
        self.kept(name, range)
    }

    fn kept(self, name: &str, range: RangeInclusive<f32>) -> Option<f32> {
        let value = self.get(name, Value::as_f64)?;
        Some(narrow(value).clamp(*range.start(), *range.end()))
    }

    /// A number that is meant to be whole. The caller rounds it.
    #[must_use]
    pub fn whole_or(self, name: &str, range: RangeInclusive<f32>, usual: f32) -> f32 {
        self.list(name, Some(Usual::Number(usual)), || {
            Accepts::Whole(range.clone())
        });
        self.kept(name, range).unwrap_or(usual)
    }

    /// The highest of `choices`, which go up, that is not above the number of the song.
    #[must_use]
    pub fn number_of(self, name: &str, choices: &[f32], usual: f32) -> f32 {
        self.list(name, Some(Usual::Number(usual)), || {
            Accepts::Numbers(choices.to_vec())
        });
        self.get(name, Value::as_f64).map_or(usual, |value| {
            let below = choices
                .iter()
                .rev()
                .find(|choice| f64::from(**choice) <= value);
            below.or(choices.first()).copied().unwrap_or(usual)
        })
    }

    /// True when it is on.
    #[must_use]
    pub fn flag(self, name: &str) -> bool {
        self.choice_or(name, false)
    }

    /// On or off, or `usual` when the song does not say.
    #[must_use]
    pub fn choice_or(self, name: &str, usual: bool) -> bool {
        self.list(name, Some(Usual::Switch(usual)), || Accepts::Switch);
        self.get(name, Value::as_bool).unwrap_or(usual)
    }

    /// A setting that is a text.
    pub fn text(self, name: &str) -> Option<&'a str> {
        self.get(name, Value::as_str)
    }

    /// The choice a word stands for, or `usual` when the song names none of them.
    #[must_use]
    pub fn one_of_or<T: Copy + PartialEq>(self, name: &str, choices: &[(&str, T)], usual: T) -> T {
        let word = choices
            .iter()
            .find(|(_, choice)| *choice == usual)
            .map(|(word, _)| Usual::Word((*word).into()));
        self.list(name, word, || {
            Accepts::Words(choices.iter().map(|(word, _)| (*word).into()).collect())
        });
        self.get(name, |value| {
            let word = value.as_str()?;
            let (_, choice) = choices.iter().find(|(choice, _)| *choice == word)?;
            Some(*choice)
        })
        .unwrap_or(usual)
    }

    /// A time, up to a minute.
    #[must_use]
    pub fn seconds(self, name: &str) -> Option<f32> {
        self.number(name, 0.0..=60.0)
    }

    /// A time, or `usual` when the song does not give one.
    #[must_use]
    pub fn seconds_or(self, name: &str, usual: f32) -> f32 {
        self.number_or(name, 0.0..=60.0, usual)
    }

    /// The settings inside a setting.
    #[must_use]
    pub fn group(self, name: &'a str) -> Self {
        self.list(name, None, || Accepts::Group);
        Self {
            values: self.get(name, Value::as_object),
            group: Some(name),
            outer: self.group,
            ..self
        }
    }

    /// An envelope, with `default` for what the song leaves out.
    #[must_use]
    pub fn envelope(self, default: AdsrParams) -> AdsrParams {
        AdsrParams {
            attack: self.seconds_or("attack", default.attack),
            decay: self.seconds_or("decay", default.decay),
            sustain: self.number_or("sustain", 0.0..=1.0, default.sustain),
            release: self.seconds_or("release", default.release),
        }
    }
}
