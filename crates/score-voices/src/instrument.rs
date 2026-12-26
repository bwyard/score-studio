use crate::params::{Accepts, Asked, Listed, Params, Takes};
use crate::sound::Sound;
use crate::voices::{self, Missing, NAMES};
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::fmt;

/// The shortest release. Less than this clicks.
const RELEASE: f32 = 0.004;

/// The value of a setting. The names are those of the song language.
#[derive(Clone, Copy, Debug, PartialEq)]
#[non_exhaustive]
pub enum Setting<'a> {
    /// `("decay", 0.4.into())`
    Number(f32),
    /// `("wave", "sine".into())`
    Word(&'a str),
    /// `("open", true.into())`
    Switch(bool),
}

impl From<f32> for Setting<'_> {
    fn from(number: f32) -> Self {
        Self::Number(number)
    }
}

impl<'a> From<&'a str> for Setting<'a> {
    fn from(word: &'a str) -> Self {
        Self::Word(word)
    }
}

impl From<bool> for Setting<'_> {
    fn from(is_on: bool) -> Self {
        Self::Switch(is_on)
    }
}

impl Setting<'_> {
    fn value(self) -> Value {
        match self {
            Self::Number(number) => number.into(),
            Self::Word(word) => word.into(),
            Self::Switch(is_on) => is_on.into(),
        }
    }
}

/// Why an instrument cannot be set up.
#[derive(Clone, Debug, PartialEq)]
#[non_exhaustive]
pub enum Unknown {
    /// There is none with this name. [`Instrument::names`] has them all.
    Instrument(String),
    /// A `sample` plays a sound, so it is made with [`Instrument::of_sound`].
    NeedsSound,
    /// The instrument has no such setting.
    Setting {
        /// The name of the instrument.
        instrument: String,
        /// The setting that was asked for.
        setting: String,
        /// Those it has.
        choices: Vec<String>,
    },
    /// The instrument has this setting, but it cannot be this.
    Value {
        /// The name of the instrument.
        instrument: String,
        /// The name of the setting.
        setting: String,
        /// What it can be.
        wanted: Accepts,
    },
}

impl fmt::Display for Unknown {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Instrument(name) => write!(
                f,
                "there is no instrument '{name}', only {}",
                NAMES.join(", ")
            ),
            Self::NeedsSound => {
                write!(f, "a 'sample' needs a sound: use Instrument::of_sound")
            }
            Self::Setting {
                instrument,
                setting,
                choices,
            } if choices.is_empty() => {
                write!(
                    f,
                    "'{instrument}' has no settings, so '{setting}' does nothing"
                )
            }
            Self::Setting {
                instrument,
                setting,
                choices,
            } => write!(
                f,
                "'{instrument}' has no setting '{setting}', only {}",
                choices.join(", ")
            ),
            Self::Value {
                instrument,
                setting,
                wanted,
            } => write!(f, "'{setting}' of '{instrument}' has to be {wanted}"),
        }
    }
}

impl std::error::Error for Unknown {}

/// An instrument with its settings. Can be copied to the audio thread.
///
/// What needs the note before it is not here: the accent and slide of a bass-303, the glide of a theremin, and a morphing
/// wave that goes on from note to note. With `wavetable`, every note starts at the same place of the morph.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Instrument {
    pub(crate) kind: voices::Instrument,
}

impl Instrument {
    /// Every name that [`Self::named`] knows, in the order of the alphabet.
    #[must_use]
    pub fn names() -> &'static [&'static str] {
        &NAMES
    }

    /// Every setting of an instrument, or of `sample`, in the order of the alphabet: what it can be, and what it is when
    /// nobody sets it.
    ///
    /// `filter.Q` is in decibels, from -30 to 30. With the `filter.type` `bandpass` it is a ratio from 0.01 to 100.
    ///
    /// ```
    /// use score_voices::{Accepts, Instrument, Usual};
    ///
    /// let settings = Instrument::settings("piano")?;
    /// let (name, touch) = &settings[2];
    /// assert_eq!(name, "touch");
    /// assert_eq!(touch.accepts, Accepts::Number(0.0..=1.0));
    /// assert_eq!(touch.usual, Some(Usual::Number(0.5)));
    /// # Ok::<(), score_voices::Unknown>(())
    /// ```
    pub fn settings(name: &str) -> Result<Vec<(String, Listed)>, Unknown> {
        if name != "sample" && !NAMES.contains(&name) {
            return Err(Unknown::Instrument(name.into()));
        }
        Ok(listed(name, Map::new())
            .into_iter()
            .filter(|(_, listed)| listed.accepts != Accepts::Group)
            .collect())
    }

    /// An instrument of the song language. A setting inside a group has a dot in its name. A number outside the range of
    /// its setting counts as the nearest one within it, and [`Self::settings`] has the ranges. May allocate, so call it away from the audio thread.
    ///
    /// ```
    /// use score_voices::Instrument;
    ///
    /// assert!(Instrument::named("piano", &[]).is_ok());
    /// assert!(Instrument::named("synth", &[("wave", "sine".into()), ("envelope.attack", 0.2.into())]).is_ok());
    /// let wrong = Instrument::named("tom", &[("wobble", 1.0.into())]).map_err(|error| error.to_string());
    /// assert_eq!(wrong, Err("'tom' has no setting 'wobble', only decay, pitchFall, pitchFrom".into()));
    /// ```
    pub fn named(name: &str, settings: &[(&str, Setting)]) -> Result<Self, Unknown> {
        match name {
            "sample" => Err(Unknown::NeedsSound),
            _ if NAMES.contains(&name) => Self::set(name, settings, None),
            _ => Err(Unknown::Instrument(name.into())),
        }
    }

    /// An instrument that plays a sound, at its own speed for a C4. Its settings are those of `sample`.
    ///
    /// The sound has to be at the sample rate that is given to [`LiveNote::start`](crate::LiveNote::start), or it plays at
    /// another speed and pitch.
    pub fn of_sound(sound: Sound, settings: &[(&str, Setting)]) -> Result<Self, Unknown> {
        Self::set("sample", settings, Some(sound))
    }

    fn set(
        name: &str,
        settings: &[(&str, Setting)],
        sound: Option<Sound>,
    ) -> Result<Self, Unknown> {
        let values = tree(settings);
        let read = |params: Params| {
            voices::Instrument::read(name, params, |_| sound.ok_or(Missing::Instrument))
        };
        let asked = Asked::default();
        let kind = read(Params::noting_in_full(&values, &asked))
            .map_err(|_| Unknown::Instrument(name.into()))?;
        let asked = asked.into_inner();
        let unused: Vec<&str> = settings
            .iter()
            .map(|(path, _)| *path)
            .filter(|path| !asked.contains(*path))
            .collect();
        let Some(first) = unused.first() else {
            return Ok(Self { kind });
        };
        let takes = listed(name, values);
        // A number in the place of a group is why the settings of the group are not used.
        let wrong = unused
            .iter()
            .find(|path| takes.get(**path).map(|listed| &listed.accepts) == Some(&Accepts::Group))
            .unwrap_or(first);
        Err(match takes.get(*wrong) {
            Some(wanted) => Unknown::Value {
                instrument: name.into(),
                setting: (*wrong).into(),
                wanted: wanted.accepts.clone(),
            },
            None => Unknown::Setting {
                instrument: name.into(),
                setting: (*wrong).into(),
                choices: takes
                    .into_iter()
                    .filter(|(_, listed)| listed.accepts != Accepts::Group)
                    .map(|(path, _)| path)
                    .collect(),
            },
        })
    }
}

/// What every setting of an instrument can be, next to these.
fn listed(name: &str, mut values: Map<String, Value>) -> BTreeMap<String, Listed> {
    // Some settings only count once there is a filter.
    let filter = values.entry("filter").or_insert(Value::Null);
    if !filter.is_object() {
        *filter = Value::Object(Map::new());
    }
    let takes = Takes::default();
    let _ = voices::Instrument::read(name, Params::listing(&values, &takes), |_| {
        Ok(Sound::new(Vec::new()))
    });
    takes.into_inner()
}

/// The settings as a song has them, with groups inside each other.
fn tree(settings: &[(&str, Setting)]) -> Map<String, Value> {
    let mut values = Map::new();
    for (path, setting) in settings {
        let setting = match setting {
            Setting::Number(seconds) if path.rsplit('.').next() == Some("release") => {
                // Not `max`, which would make a number of what is none.
                Setting::Number(if *seconds < RELEASE {
                    RELEASE
                } else {
                    *seconds
                })
            }
            other => *other,
        };
        put(&mut values, path, setting.value());
    }
    values
}

fn put(values: &mut Map<String, Value>, path: &str, value: Value) {
    match path.split_once('.') {
        None => {
            values.insert(path.into(), value);
        }
        Some((group, rest)) => {
            let group = values
                .entry(group)
                .or_insert_with(|| Value::Object(Map::new()));
            if let Value::Object(group) = group {
                put(group, rest, value);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Unit, Usual};

    fn message(name: &str, settings: &[(&str, Setting)]) -> String {
        Instrument::named(name, settings)
            .expect_err("not an instrument")
            .to_string()
    }

    #[test]
    fn every_instrument_of_the_language_has_its_name_in_the_list() {
        let all: BTreeMap<String, f32> =
            serde_json::from_str(include_str!("../../../fixtures/gains.json")).expect("names");
        let playable: Vec<String> = all
            .into_keys()
            .filter(|name| name != "bus" && name != "sample")
            .collect();
        assert_eq!(playable, Instrument::names());
        for name in Instrument::names() {
            assert!(Instrument::named(name, &[]).is_ok(), "{name}");
        }
    }

    fn set(name: &str, settings: &[(&str, Setting)]) -> Instrument {
        Instrument::named(name, settings).expect("an instrument")
    }

    /// Every setting of every instrument, as `("piano", "touch", …)`.
    fn everything() -> impl Iterator<Item = (&'static str, String, Listed)> {
        Instrument::names().iter().flat_map(|name| {
            let settings = Instrument::settings(name).expect("settings");
            settings
                .into_iter()
                .map(|(path, listed)| (*name, path, listed))
        })
    }

    /// The list is what others draw their knobs from, so a knob nobody touched has to change nothing.
    #[test]
    fn a_setting_at_its_usual_value_changes_nothing() {
        let changed = everything().filter_map(|(name, path, listed)| {
            let usual: Setting = match listed.usual.as_ref()? {
                Usual::Number(number) => (*number).into(),
                Usual::Word(word) => word.as_str().into(),
                Usual::Switch(is_on) => (*is_on).into(),
            };
            // These have no filter until a song asks for one.
            let is_new = path.starts_with("filter.") && ["synth", "arp"].contains(&name);
            let others = if is_new {
                vec![("filter.type", "lowpass".into())]
            } else {
                vec![]
            };
            let all = [&others[..], &[(path.as_str(), usual)]].concat();
            (set(name, &all) != set(name, &others)).then(|| format!("{name} {path} {usual:?}"))
        });
        assert_eq!(changed.collect::<Vec<_>>(), Vec::<String>::new());
    }

    /// An operator has no fixed pitch until it gets one. An electric piano has two lengths, one while the key is held and
    /// one that is heard, and `decay` sets both.
    fn has_none(name: &str, path: &str) -> bool {
        path.rsplit('.').next() == Some("fixed")
            || (["rhodes", "wurlitzer"].contains(&name) && path == "envelope.decay")
    }

    #[test]
    fn a_usual_value_is_one_that_can_be_set() {
        let wrong = everything().filter(|(name, path, listed)| !match (
            &listed.accepts,
            &listed.usual,
        ) {
            (Accepts::Number(_), None) => has_none(name, path),
            (Accepts::Number(range), Some(Usual::Number(number))) => range.contains(number),
            (Accepts::Whole(range), Some(Usual::Number(number))) => {
                range.contains(number) && number.fract() == 0.0
            }
            (Accepts::Numbers(numbers), Some(Usual::Number(number))) => numbers.contains(number),
            (Accepts::Words(words), Some(Usual::Word(word))) => words.contains(word),
            (Accepts::Switch, Some(Usual::Switch(_))) => true,
            _ => false,
        });
        let wrong = wrong.map(|(name, path, listed)| {
            format!("{name} {path} {:?} {:?}", listed.accepts, listed.usual)
        });
        assert_eq!(wrong.collect::<Vec<_>>(), Vec::<String>::new());
    }

    /// A knob that does nothing would be worse than none.
    #[test]
    fn every_setting_changes_something() {
        let silent = everything().filter_map(|(name, path, listed)| {
            let values: Vec<Setting> = match &listed.accepts {
                Accepts::Number(range) | Accepts::Whole(range) => {
                    vec![(*range.start()).into(), (*range.end()).into()]
                }
                Accepts::Numbers(numbers) => numbers.iter().map(|&number| number.into()).collect(),
                Accepts::Words(words) => words.iter().map(|word| Setting::Word(word)).collect(),
                _ => vec![true.into(), false.into()],
            };
            let untouched = set(name, &[]);
            let is_silent = values
                .into_iter()
                .all(|value| set(name, &[(path.as_str(), value)]) == untouched);
            is_silent.then(|| format!("{name} {path}"))
        });
        assert_eq!(silent.collect::<Vec<_>>(), Vec::<String>::new());
    }

    #[test]
    fn a_setting_says_what_its_number_counts() {
        let unit = |name: &str, setting: &str| {
            let settings = Instrument::settings(name).expect("settings");
            let found = settings.into_iter().find(|(path, _)| path == setting);
            found.expect("a setting").1.unit
        };
        for (name, setting, wanted) in [
            ("synth", "filter.frequency", Unit::Hertz),
            ("theremin", "vibratoRate", Unit::Hertz),
            ("synth", "envelope.attack", Unit::Seconds),
            ("kick808", "pitchFall", Unit::Seconds),
            ("pad", "detune", Unit::Cents),
            ("theremin", "vibratoDepth", Unit::Cents),
            ("tom", "pitchFrom", Unit::Semitones),
            ("bass-303", "resonance", Unit::Decibels),
            ("synth", "filter.Q", Unit::Decibels),
            // The filter of a sax is a band, whose width is a ratio.
            ("sax", "filter.Q", Unit::Plain),
            ("piano", "touch", Unit::Share),
            ("kick808", "drive", Unit::Plain),
            ("fm6", "algorithm", Unit::Plain),
            ("synth", "wave", Unit::Plain),
        ] {
            assert_eq!(unit(name, setting), wanted, "{name} {setting}");
        }
    }

    /// It is open already, so the word is no mistake, and nothing to show either.
    #[test]
    fn a_hat_that_is_always_open_can_be_told_so() {
        let open = Instrument::named("hihatopen808", &[("open", true.into())]);
        assert_eq!(open, Instrument::named("hihatopen808", &[]));
        let settings = Instrument::settings("hihatopen808").expect("settings");
        assert!(settings.iter().all(|(path, _)| path != "open"));
    }

    #[test]
    fn what_does_not_exist_is_named_with_what_does() {
        for name in ["bus", "banjo", "Piano"] {
            let message = message(name, &[]);
            assert!(message.starts_with(&format!("there is no instrument '{name}', only ")));
            assert!(message.contains("acoustic-guitar, arp, bass-303, "));
        }
        assert_eq!(
            message("sample", &[]),
            "a 'sample' needs a sound: use Instrument::of_sound"
        );
        assert_eq!(
            message("bass808", &[("cutoff", 1.0.into())]),
            "'bass808' has no setting 'cutoff', only drive, envelope.attack, envelope.decay, envelope.release, \
             envelope.sustain, pitchFall, pitchFrom"
        );
        assert_eq!(
            message("hammond", &[("decay", 1.0.into())]),
            "'hammond' has no settings, so 'decay' does nothing"
        );
        assert!(message("synth", &[("cutoff", 1.0.into())]).ends_with(
            "only envelope.attack, envelope.decay, envelope.release, envelope.sustain, filter.Q, filter.frequency, \
             filter.type, frequency, wave"
        ));
    }

    #[test]
    fn a_wrong_value_is_named_with_what_it_can_be() {
        for (settings, wanted) in [
            (
                ("wave", Setting::Word("saw")),
                "'wave' of 'synth' has to be 'sine' or 'triangle' or 'square' or 'sawtooth'",
            ),
            (
                ("frequency", Setting::Number(f32::NAN)),
                "'frequency' of 'synth' has to be a number from 1 to 20000",
            ),
            (
                ("filter", Setting::Number(800.0)),
                "'filter' of 'synth' has to be a group, whose settings have a dot in their name",
            ),
            (
                ("filter.Q", Setting::Switch(true)),
                "'filter.Q' of 'synth' has to be a number from -30 to 30",
            ),
        ] {
            assert_eq!(message("synth", &[settings]), wanted);
        }
        assert_eq!(
            message("hihat", &[("open", 1.0.into())]),
            "'open' of 'hihat' has to be true or false"
        );
    }

    #[test]
    fn only_a_release_has_a_shortest_time() {
        let with = |path: &str, seconds: f32| {
            Instrument::named("synth", &[(path, seconds.into())]).expect("a synth")
        };
        assert_eq!(
            with("envelope.release", 0.0),
            with("envelope.release", 0.004)
        );
        assert_ne!(
            with("envelope.release", 0.005),
            with("envelope.release", 0.004)
        );
        assert_ne!(
            with("envelope.sustain", 0.0),
            with("envelope.sustain", 0.004)
        );
    }

    #[test]
    fn a_setting_counts_by_its_whole_name() {
        for (name, settings, wrong) in [
            (
                "synth",
                ["envelope.attack", "x.envelope.attack"],
                "x.envelope.attack",
            ),
            (
                "subsynth",
                ["filter.adsr.attack", "adsr.attack"],
                "adsr.attack",
            ),
        ] {
            let message = message(name, &settings.map(|path| (path, 0.5.into())));
            assert!(
                message.starts_with(&format!("'{name}' has no setting '{wrong}'")),
                "{message}"
            );
        }
    }

    #[test]
    fn a_number_where_a_group_belongs_is_what_is_wrong() {
        for settings in [
            ["envelope.attack", "envelope"],
            ["envelope", "envelope.attack"],
        ] {
            let message = message("synth", &settings.map(|path| (path, 1.0.into())));
            assert_eq!(
                message,
                "'envelope' of 'synth' has to be a group, whose settings have a dot in their name"
            );
        }
    }

    #[test]
    fn every_setting_of_every_instrument_is_listed_and_can_be_set() {
        for name in Instrument::names() {
            for (path, listed) in Instrument::settings(name).expect(name) {
                let values: Vec<Setting> = match &listed.accepts {
                    Accepts::Numbers(numbers) => {
                        numbers.iter().map(|&number| number.into()).collect()
                    }
                    Accepts::Number(range) | Accepts::Whole(range) => {
                        assert!(range.start() < range.end(), "{name} {path}");
                        vec![
                            Setting::Number(*range.start()),
                            Setting::Number(*range.end()),
                        ]
                    }
                    Accepts::Words(words) => words.iter().map(|word| Setting::Word(word)).collect(),
                    Accepts::Switch => vec![true.into(), false.into()],
                    Accepts::Group => panic!("{name} {path} is a group"),
                };
                for value in values {
                    let found = Instrument::named(name, &[(&path, value)]);
                    assert!(found.is_ok(), "{name} {path}: {found:?}");
                }
            }
        }
        let of = |name: &str| Instrument::settings(name).map(|all| all.len());
        assert_eq!(of("hammond"), Ok(0));
        assert_eq!(of("banjo"), Err(Unknown::Instrument("banjo".into())));
        let sample = Instrument::settings("sample").expect("a sample");
        let accepts = |setting: &str| {
            let found = sample.iter().find(|(path, _)| path == setting);
            found.map(|(_, listed)| listed.accepts.clone())
        };
        assert_eq!(accepts("loop"), Some(Accepts::Switch));
        assert_eq!(accepts("fit"), Some(Accepts::Number(0.0625..=1_024.0)));
    }

    #[test]
    fn a_group_in_a_group_can_be_set() {
        let usual = Instrument::named("subsynth", &[]).expect("a synth");
        let slow = Instrument::named("subsynth", &[("filter.adsr.attack", 0.5.into())]);
        assert_ne!(slow.expect("a synth"), usual);
        let message = message("subsynth", &[("filter.adsr.attack", true.into())]);
        assert!(message.starts_with("'filter.adsr.attack' of 'subsynth' has to be a number"));
    }
}
