use crate::convert::narrow;
use prime_osc::AdsrParams;
use serde_json::{Map, Value};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::ops::RangeInclusive;

/// Names of the settings an instrument has asked for.
pub type Asked = RefCell<BTreeSet<String>>;

/// What each setting can be, by its full name.
pub type Takes = RefCell<BTreeMap<String, String>>;

/// Instrument settings as the song wrote them.
#[derive(Clone, Copy, Debug)]
pub struct Params<'a> {
    values: Option<&'a Map<String, Value>>,
    asked: Option<&'a Asked>,
    takes: Option<&'a Takes>,
    /// Name of the group these settings are in, and of the one around it.
    group: Option<&'a str>,
    outer: Option<&'a str>,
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
        }
    }

    /// Note every setting that is asked for in `asked`, to find the ones nothing uses.
    pub fn noting(params: &'a Map<String, Value>, asked: &'a Asked) -> Self {
        Self {
            asked: Some(asked),
            ..Self::new(params)
        }
    }

    /// Note what every setting that is asked for can be.
    pub fn listing(params: &'a Map<String, Value>, takes: &'a Takes) -> Self {
        Self {
            takes: Some(takes),
            ..Self::new(params)
        }
    }

    fn list(self, name: &str, what: impl FnOnce() -> String) {
        if let Some(takes) = self.takes {
            let path: Vec<&str> = [self.outer, self.group, Some(name)]
                .into_iter()
                .flatten()
                .collect();
            takes.borrow_mut().insert(path.join("."), what());
        }
    }

    fn note(self, name: &str) {
        if let Some(asked) = self.asked {
            asked.borrow_mut().insert(match self.group {
                Some(group) => format!("{group}.{name}"),
                None => name.to_string(),
            });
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
        self.list(name, || {
            format!("a number from {} to {}", range.start(), range.end())
        });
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
        self.list(name, || "true or false".into());
        self.get(name, Value::as_bool)
    }

    /// A setting that is a text.
    pub fn text(self, name: &str) -> Option<&'a str> {
        self.get(name, Value::as_str)
    }

    /// The choice a word stands for.
    pub fn one_of<T: Copy>(self, name: &str, choices: &[(&str, T)]) -> Option<T> {
        self.list(name, || {
            let words: Vec<String> = choices
                .iter()
                .map(|(word, _)| format!("'{word}'"))
                .collect();
            words.join(" or ")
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
        self.list(name, || {
            format!("settings of its own, each with a name like '{name}.…'")
        });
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
