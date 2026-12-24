use crate::Failure;
use crate::preparer::{Preparer, silence_after};
use score_engine::{Bar, Engine, Frame, Sound};
use std::io::{BufRead, Write};

/// Frames worked out at a time.
const BLOCK: usize = 512;

/// Work out the sound of bar plans, one line of JSON each, as fast as the computer can.
///
/// It is the sound [`conduct`](crate::conduct()) plays when every bar arrives in time, with the same
/// bar at the end in which the last notes ring out. `hear` receives every frame.
///
/// `load` reads sound files, as in [`conduct`](crate::conduct()). What the engine has to leave out is
/// explained in `problems`.
///
/// # Errors
/// When there are no bars, when one cannot be played, or when `hear` fails. Playing on, as a live set
/// does, would leave a mistake in the recording.
pub fn render(
    plans: impl BufRead,
    problems: &mut impl Write,
    sample_rate: u32,
    load: impl FnMut(&str, u32) -> Result<Sound, String>,
    mut hear: impl FnMut(Frame) -> Result<(), Failure>,
) -> Result<(), Failure> {
    let mut bars = Preparer::new(sample_rate, load, problems);
    let mut playing: Option<Engine> = None;
    let mut last = None;
    let mut play_bar = |engine: Option<Engine>, bar: Box<Bar>| -> Result<Engine, Failure> {
        let mut engine = match engine {
            Some(engine) => engine.next_bar(Some(bar)).0,
            None => Engine::new(bar, sample_rate),
        };
        let mut frames = [[0.0; 2]; BLOCK];
        while !engine.at_bar_line() {
            let count = engine.until_bar_line(BLOCK);
            let frames = frames.get_mut(..count).unwrap_or_default();
            engine = engine.render_on_all_cores(frames);
            frames.iter().try_for_each(|frame| hear(*frame))?;
        }
        Ok(engine)
    };
    for line in plans.lines() {
        let (plan, bar) = bars.read(&line?)?;
        playing = Some(play_bar(playing.take(), bar)?);
        last = Some(plan);
    }
    let end = silence_after(&last.ok_or("no bars to play")?);
    play_bar(playing, bars.prepare(&end)?)?;
    Ok(())
}
