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
pub type Takes = RefCell<BTreeMap<String, Accepts>>;

/// What a setting can be.
#[derive(Clone, Debug, PartialEq)]
#[non_exhaustive]
pub enum Accepts {
    /// A number from the first to the last. One outside counts as the nearest of those.
    Number(RangeInclusive<f32>),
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

    fn list(self, name: &str, what: impl FnOnce() -> Accepts) {
        if let Some(takes) = self.takes {
            takes
                .borrow_mut()
                .insert(self.path(name, self.outer), what());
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
    pub fn number(self, name: &str, range: RangeInclusive<f32>) -> Option<f32> {
        self.list(name, || Accepts::Number(range.clone()));
        let value = self.get(name, Value::as_f64)?;
        Some(narrow(value).clamp(*range.start(), *range.end()))
    }

    /// True when it is on.
    #[must_use]
    pub fn flag(self, name: &str) -> bool {
        self.choice(name).unwrap_or(false)
    }

    /// On or off, or `None` when the song does not say.
    pub fn choice(self, name: &str) -> Option<bool> {
        self.list(name, || Accepts::Switch);
        self.get(name, Value::as_bool)
    }

    /// A setting that is a text.
    pub fn text(self, name: &str) -> Option<&'a str> {
        self.get(name, Value::as_str)
    }

    /// The choice a word stands for.
    pub fn one_of<T: Copy>(self, name: &str, choices: &[(&str, T)]) -> Option<T> {
        self.list(name, || {
            Accepts::Words(choices.iter().map(|(word, _)| (*word).into()).collect())
        });
        self.get(name, |value| {
            let word = value.as_str()?;
            let (_, choice) = choices.iter().find(|(choice, _)| *choice == word)?;
            Some(*choice)
        })
    }

    /// A time, up to a minute.
    #[must_use]
    pub fn seconds(self, name: &str) -> Option<f32> {
        self.number(name, 0.0..=60.0)
    }

    /// The settings inside a setting.
    #[must_use]
    pub fn group(self, name: &'a str) -> Self {
        self.list(name, || Accepts::Group);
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
            attack: self.seconds("attack").unwrap_or(default.attack),
            decay: self.seconds("decay").unwrap_or(default.decay),
            sustain: self.number("sustain", 0.0..=1.0).unwrap_or(default.sustain),
            release: self.seconds("release").unwrap_or(default.release),
        }
    }
}
