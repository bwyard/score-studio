use prime_osc::AdsrParams;
use serde_json::{Map, Value};
use std::cell::RefCell;
use std::collections::BTreeSet;
use std::ops::RangeInclusive;

/// Names of the settings an instrument has asked for.
pub type Asked = RefCell<BTreeSet<String>>;

/// Instrument settings as the song wrote them.
#[derive(Clone, Copy)]
pub struct Params<'a> {
    values: Option<&'a Map<String, Value>>,
    asked: Option<&'a Asked>,
}

impl<'a> Params<'a> {
    pub fn new(params: &'a Map<String, Value>) -> Self {
        Self {
            values: Some(params),
            asked: None,
        }
    }

    /// Note every setting that is asked for in `asked`, to find the ones nothing uses.
    pub fn noting(params: &'a Map<String, Value>, asked: &'a Asked) -> Self {
        Self {
            values: Some(params),
            asked: Some(asked),
        }
    }

    fn get(self, name: &str) -> Option<&'a Value> {
        if let Some(asked) = self.asked {
            asked.borrow_mut().insert(name.to_string());
        }
        self.values.and_then(|params| params.get(name))
    }

    /// A number kept within `range`, or `None` when the song does not set it.
    pub fn number(self, name: &str, range: RangeInclusive<f32>) -> Option<f32> {
        let value = self.get(name)?.as_f64()?;
        Some((value as f32).clamp(*range.start(), *range.end()))
    }

    pub fn flag(self, name: &str) -> bool {
        self.get(name).and_then(Value::as_bool).unwrap_or(false)
    }

    pub fn text(self, name: &str) -> Option<&'a str> {
        self.get(name).and_then(Value::as_str)
    }

    pub fn seconds(self, name: &str) -> Option<f32> {
        self.number(name, 0.0..=60.0)
    }

    pub fn group(self, name: &str) -> Self {
        Self {
            values: self.get(name).and_then(Value::as_object),
            asked: None,
        }
    }

    pub fn envelope(self, default: AdsrParams) -> AdsrParams {
        AdsrParams {
            attack: self.seconds("attack").unwrap_or(default.attack),
            decay: self.seconds("decay").unwrap_or(default.decay),
            sustain: self.number("sustain", 0.0..=1.0).unwrap_or(default.sustain),
            release: self.seconds("release").unwrap_or(default.release),
        }
    }
}
