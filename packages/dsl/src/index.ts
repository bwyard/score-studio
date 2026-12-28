export { Song, newSeed } from './song.js'
export { Intro, Buildup, Drop, Breakdown, Outro } from './sections.js'
export { Track } from './track.js'
export { Bus } from './bus.js'
export { Sequence } from './sequence.js'
export { Kick, Snare, HiHat, Kick808, Kick909, Hihat808, HihatOpen808, Snare909, Clap909, Cowbell808, Hihat909, HihatOpen909, Crash, Ride, Tom, Conga, Rimshot, Shaker, Tambourine, KickHardstyle, KickHardcore, Snare808, Clap808, Tom808, Conga808, Rimshot808, Claves808, Maracas808, Cymbal808 } from './percussion.js'
export { Synth, Sample, Theremin, Sax, Arp, Bass303, SubSynth, FMSynth, FM6, Reese, Bass808, Donk, Noise, Hoover, SyncLead, Piano, Bowed, Blown, Rain, StringMachine, Wind, Swarm, Folded, Mallet, Pad, Pluck, Stab, Rhodes, Wurlitzer, Hammond, Clavinet, DX7Lead, WavetableSynth, SuperSaw, WobbleBass, KarplusSynth, Guitar, AcousticGuitar, BassGuitar, Trumpet, Trombone, FrenchHorn, Flugelhorn } from './melodic.js'
export type { Bass303Part, FM6Part, FMSynthPart, SubSynthPart } from './melodic.js'
export { chord, readChord, readKey, scale, progression, pitchClasses, Scale, Progression, SCALE_NAMES, CHORD_TYPES } from './theory.js'
export type { ChordName } from './theory.js'
export type { Bars, Change, Chunk, Variation } from './chain.types.js'
export type { ScaleObject, ProgressionObject } from './theory.js'
export { defineGenre, DEFAULT_REGISTRY, Techno, House, DeepHouse, DnB, Dubstep, Hardstyle, Trance, FutureBass, Trap, Psytrance, IDM, Ambient, Synthwave, LoFi, MinimalTechno, AcidHouse } from './genre.js'
export { defineGroove, GrooveStraight, GrooveShuffle, GrooveSwing16, GrooveHipHop, GrooveLatin, GrooveMPC } from './groove.js'
export type { PartDescriptor, ChainablePart, ChainMethods, PatternCtx, SendDescriptor, SidechainDescriptor } from './chain.js'
export { createPart, defineInstrument, extendPart } from './chain.js'
export {
  validateSpeed,        validateSlow,         validateFast,         validateSource,
  validateEuclidean,    validateShift,        validateStutter,
  validateDegrade,      validateHumanize,     validateSwing,
  validateEvery,        validateRepeat,       validatePattern,
  validateStepProb,     validateStretch,      validatePhase,
  validateBarNumber,    validateFadeBars,
  validateNote,         validateNotes,        validateScale,
  validatePitch,        validateOctave,       validateGlide,
  validateDur,          validateVolume,       validateAdsrTime,
  validateSustain,      validatePan,          validateWiden,
  validateFilter,       validateEq,           validateBit,
  validateSaturate,     validateReverbWet,    validateDelay,
  validateModDepth,     validateLfoRate,      validatePerBar,      validateSwell,
  validateSend,         validateChokeGroup,   validateModulateParam,
  validateColor,        validateGlyph,        validateLabel,
  validateSeed,         validateModel,        validateOpacity,
  validateGain,         validateBarCount,
} from './validators.js'
export { noteHz, resolveFreq } from './notes.js'
export { commandFor, OPTIONS } from './options.js'
export { EFFECT_SETTINGS, INSTRUMENT_SETTINGS, SONG_SETTINGS } from './settings.generated.js'
export type { Setting, Settings } from './settings.generated.js'
export type { Option } from './options.js'
export { createStage, LIVE_INSTRUMENTS } from './live.js'
export type { LiveWords, Stage } from './live.js'
export { evenly, isPhrase, isRest, onlyHits, placeInText, readPhrase, readValues, shiftedPhrase, stepsOf, withSteps } from './notation.js'
export type { Phrase, PhraseEvent, TextPlace } from './notation.js'
export { soundOf, wholeOf } from './layers.js'
export { drift, keepFor } from './modifiers.js'
export { lfo, sine, ramp, lorenz, ou, logistic } from './modulation.js'
export type { ModulationDescriptor } from './modulation.js'
export type {
  SongDefinition,
  SongProps,
  SectionDefinition,
  SectionType,
  TrackComponent,
  TrackProps,
  InstrumentDescriptor,
  KickProps,
  SnareProps,
  HiHatProps,
  SynthDSLProps,
  SampleProps,
  ThereminDSLProps,
  SaxDSLProps,
  ArpDSLProps,
  Kick808DSLProps,
  Kick909DSLProps,
  Hihat808DSLProps,
  HihatOpen808DSLProps,
  Snare909DSLProps,
  Clap909Props,
  Snare808Props,
  Clap808Props,
  Tom808Props,
  Conga808Props,
  Rimshot808Props,
  Claves808Props,
  Maracas808Props,
  Cymbal808Props,
  Cowbell808Props,
  Hihat909Props,
  HihatOpen909Props,
  CrashProps,
  RideProps,
  TomProps,
  CongaProps,
  RimshotProps,
  ShakerProps,
  TambourineProps,
  KickHardstyleProps,
  KickHardcoreProps,
  Bass303Props,
  DX7LeadProps,
  PadProps,
  StabProps,
  SuperSawProps,
  WavetableProps,
  WobbleProps,
  SubSynthDSLProps,
  Bass808Props,
  DonkProps,
  FM6Props,
  HooverProps,
  NoiseProps,
  PianoProps,
  BowedProps,
  BlownProps,
  RainProps,
  StringMachineProps,
  WindProps,
  SwarmProps,
  FoldedProps,
  MalletProps,
  SyncLeadProps,
  ReeseProps,
  FMSynthDSLProps,
} from './types.js'
