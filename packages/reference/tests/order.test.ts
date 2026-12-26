import { completionsAt, entryOf, factsOf, REFERENCE } from '@score/reference'
import type { Setting } from '@score/reference'
import { readLiveSong } from '@score/play'
import { describe, expect, it } from 'vitest'
import { choose, completions, cut, help, labels } from './helpers.js'

const MODULE = "import { Kick, Synth, Song } from '@score/dsl'\n"

const numbers = (marked: string): ReadonlyArray<number> => labels(marked).filter(label => /^-?[\d.]+$/.test(label)).map(Number)

describe('the most useful comes first', () => {
  it.each(["kick('x').every(4, |)", "kick('x').fill(8, |)", "kick('x').sometimes(|)", "kick('x').use(|)", "synth('a4').layer(|)"])('for a change: when and how high, at %s', marked => {
    const all = labels(marked)
    expect(['fast', 'rev', 'stutter'].filter(name => all.indexOf(name) > 5)).toEqual([])
    expect(Math.min(all.indexOf('oct'), all.indexOf('octave'))).toBeLessThan(6)
    const last = Math.max(...['fast', 'rev', 'stutter', 'oct', 'octave'].map(name => all.indexOf(name)))
    expect(['volume', 'vol', 'cut', 'attack', 'filter'].filter(name => all.indexOf(name) < last)).toEqual([])
  })

  it('for a command: what examples do with it, and not what is an option or a function there', () => {
    const uses = (id: string): number => entryOf(id)?.uses ?? 0
    expect(uses('.vol')).toBeGreaterThan(uses('.pattern'))
    expect(uses('.fast')).toBeGreaterThan(uses('.euclidean'))
    expect(uses('.pattern')).toBeLessThan(10)
    expect(uses('.euclidean')).toBeLessThan(6)
    expect(labels("kick('x').|").slice(0, 5)).toEqual(expect.arrayContaining(['vol', 'cut', 'fast']))
  })

  it.each([
    ['a sound of its own', "dark = cut(400)\nbass('a2').use(|)", 'dark'], ['a sound for a change', "dark = cut(400)\nbass('a2').every(4, |)", 'dark'], ['a function', "dark = p => p.cut(400)\nbass('a2').use(|)", 'dark'], ['a function with brackets', "dark = (p) => p.cut(400)\nbass('a2').use(|)", 'dark'],
    ['a function with its word', "function dark(p) { return p.cut(400) }\nbass('a2').use(|)", 'dark'], ['a track for a layer', "low = bass('a2')\nkick('x').layer(|)", 'low'], ['a track to follow', "low = bass('a2')\nkick('x').duck(|)", 'low'], ['a track to go on with', "mel = synth('a4')\n|", 'mel'], ['a variable as a value', 'size = 4\nother = |', 'size'],
    ['the parts of a song', `${MODULE}const drum = Kick('x')\nexport default Song(128, [|])`, 'drum'], ['the parts of a song with options', `${MODULE}const drum = Kick('x')\nexport default Song({ tracks: [|] })`, 'drum'], ['the parts of a section', `${MODULE}const drum = Kick('x')\nconst first = Intro(8, [|])`, 'drum'],
  ])('for %s', (_name, marked, name) => { expect(labels(marked)[0]).toBe(name) })

  it('for something else than the names are, they come last', () => {
    expect(labels("low = bass('a2')\nkick('x').every(4, |)").indexOf('low')).toBeGreaterThan(20)
    expect(labels("size = 4\nkick('x').every(4, |)").indexOf('size')).toBeGreaterThan(20)
    expect(labels("dark = cut(400)\nkick('x').vol(|)").indexOf('dark')).toBeGreaterThan(5)
  })

  it('for tracks and sections: parts and sections, and no steps', () => {
    const tracks = labels(`${MODULE}export default Song(128, [|])`)
    expect(tracks.slice(0, 2).sort()).toEqual(['Kick', 'Synth'])
    expect(tracks).not.toContain('1')
    expect(labels(`${MODULE}export default Song({ arrangement: [|] })`).slice(0, 5).sort()).toEqual(['Breakdown', 'Buildup', 'Drop', 'Intro', 'Outro'])
  })

  it('for a change on an instrument: what does something there', () => {
    const cut = completions("bus('kick').every(4, |)").find(({ label }) => label === 'pitch')
    expect(cut?.fit).toBe('silent')
    expect(completions("synth('a4').every(4, |)").find(({ label }) => label === 'pitch')?.fit).toBe('works')
  })
})

describe('between quotes, what the text is made of comes first', () => {
  it.each([
    ['chords', "pad('am f c |')", ['am', 'c', 'f']], ['chords in turn', "pad('<am f |')", ['am', 'f']], ['chords before a rest', "pad('am f ~ |')", ['am', 'f']], ['numbers', "key('a minor')\nbass('0 |')", ['0', '1', '2', '3']], ['numbers behind it', "bass('| 4 7')", ['0', '1', '2', '3']],
    ['notes, those of the song first', "bass('a2 e2 g2 |')", ['a2', 'e2', 'g2', 'b2', 'c2', 'd2', 'f2']], ['notes of this text before those of others', "synth('f#5')\nbass('a2 |')", ['a2', 'f#5']], ['notes as high as the last', "bass('a5 |')", ['a5', 'b5', 'c5']], ['a chord that is half typed', "pad('am f|')", ['fm']],
  ])('for %s', (_name, marked, first) => { expect(labels(marked).filter(label => !label.startsWith('*') && label !== '(3,8)' && !/^[?@!]/.test(label)).slice(0, first.length)).toEqual(first) })
})

describe('numbers to choose', () => {
  const settings = REFERENCE.flatMap(entry => [...entry.takes, ...entry.options ?? []].map(setting => ({ entry, setting })))

  it('are round', () => {
    ["synth('a4').echo('8.', |)", "synth('a4').delay('8', |)", "synth('a4').phaser(|)", "synth('a4').flange(|)", "kick('x').vol(|)", `${MODULE}const one = Synth({ effects: [Delay({ feedback: |})] })`, `${MODULE}const one = Synth({ effects: [Phaser({ feedback: |})] })`].forEach(marked => {
      expect(numbers(marked).length).toBeGreaterThan(1)
      expect(numbers(marked).filter(number => String(number).length > 5)).toEqual([])
    })
  })

  it('leave out the ends of a wide range', () => {
    expect(numbers("synth('a4').fast(|)")).toEqual([2, 0.5, 4, 1.5, 8, 3])
    expect(numbers('bpm(|)')).not.toEqual(expect.arrayContaining([10]))
    expect(['attack', 'release', 'glide'].flatMap(name => numbers(`synth('a4').${name}(|)`)).filter(number => number > 5 || number === 0)).toEqual([])
    expect(['attack', 'release', 'glide'].map(name => numbers(`synth('a4').${name}(|)`).length > 2)).toEqual([true, true, true])
  })

  it('do not go past the point where nothing changes', () => {
    expect(Math.max(...numbers("synth('a4').echo('8.', |)"))).toBe(0.95)
    expect(Math.max(...numbers("synth('a4').echo('8.', |)"))).toBe(entryOf('.echo')?.takes[1]?.most)
  })

  it('come after the lengths of notes where one is meant', () => { expect(labels("synth('a4').echo(|)").slice(0, 3)).toEqual(["'8.'", "'8'", "'16'"]) })

  it('are in every place that takes some, where a range is known', () => {
    const empty = settings.filter(({ entry, setting }) => entry.kind === 'command' && setting.takes[0] === 'number' && setting.range !== undefined)
      .filter(({ entry }) => entry.takes.length === 1 && numbers(`${entry.on?.[0] ?? 'synth'}('a4').${entry.name}(|)`).length === 0).map(({ entry }) => entry.id)
    expect(empty).toEqual([])
  })
})

describe('the line about a value', () => {
  const settings: ReadonlyArray<readonly [id: string, setting: Setting]> = REFERENCE.flatMap(({ id, takes, options = [] }) => [...takes, ...options].map(setting => [`${id} ${setting.name}`, setting] as const))
  const lineOf = ({ line, about }: Setting): string => line ?? about

  it('is a whole sentence', () => {
    expect(settings.filter(([, setting]) => /\b(?:e\.g|i\.e)\.(?:\s*$| From| In| \d)/.test(lineOf(setting))).map(([name]) => name)).toEqual([])
    expect(lineOf(entryOf('.scale')?.takes[0] as Setting)).toBe("A scale, e.g. `'minor'`, `'dorian'`, `'minor pentatonic'`.")
  })

  it('gives each range and default once', () => {
    const twice = settings.filter(([, setting]) => {
      const line = lineOf(setting)
      return (line.match(/[Ff]rom -?[\d.]+(?:\/\d+)?(?:,[^,.]*,)? to -?[\d.]+/g) ?? []).length > 1
    })
    expect(twice.map(([name]) => name)).toEqual([])
    const details = ["kick('x').vol(|)", "synth('a4').fast(|)", "synth('a4').cut(|)", 'bpm(|)', "synth('a4').echo('8', |)", "synth('a4').cut(lfo(|))"].map(marked => completions(marked)[0]?.detail ?? '')
    expect(details.filter(detail => (detail.match(/ without /g) ?? []).length > 1 || (detail.match(/[Ff]rom /g) ?? []).length > 1)).toEqual([])
    expect(completions('bpm(|)')[0]?.detail).toBe('Beats a minute, from 10 to 1000. 120 without it.')
  })

  it('has the range of every number that has one', () => {
    expect(settings.filter(([, { range, takes, line, about }]) => takes[0] === 'number' && range !== undefined && !/ to (?:`)?-?\d/.test(line ?? about)).map(([name]) => name)).toEqual([])
  })

  it('has facts to show apart from it', () => {
    expect(factsOf(entryOf('.wide')?.takes[0] as Setting)).toBe('From 0 to 1. 0.5 without it.')
    expect(factsOf({ name: 'x', about: 'y', takes: [] })).toBe('')
  })
})

describe('what is offered', () => {
  it.each([["a note", "bass('a2|')", 'a2'], ['a number', "kick('x').vol(.5|)", '0.5'], ['a number written in full', "kick('x').vol(0.5|)", '0.5'], ['a command without brackets', "kick('x').every(4, rev|)", 'rev'], ['a command with brackets', "kick('x').vol|(.5)", 'vol'], ['a choice', "synth('a4', { wave: 'sine|' })", 'sine'], ['a name', "low = bass('a2')\nother = low|", 'low']])(
    'is not %s that is there already', (_name, marked, label) => { expect(labels(marked)).not.toContain(label) })

  it('is what is typed in full, when choosing it adds brackets', () => { expect(labels('kick|')[0]).toBe('kick') })

  it('is one piece of code for the whole list', () => {
    ["kick('x|')", "synth('a4|')", "synth('a4 c|')", "synth('a4').vol('.5|')", "synth('a4 | c4')", "pad('[am|]')"].forEach(marked => {
      const all = completions(marked)
      expect(all.length).toBeGreaterThan(3)
      expect(new Set(all.map(({ from, to }) => `${String(from)} ${String(to)}`)).size).toBe(1)
    })
    expect(completions("kick('x|')").find(({ label }) => label === '*4')).toMatchObject({ insert: 'x*4', from: 6, to: 7, cursor: 3 })
  })

  it('has the root that a chord or a scale cannot do without', () => {
    expect(choose("synth('0 2').scale(|)", "'minor'")).toBe("synth('0 2').scale('minor', 'a|')")
    expect(choose("synth('0 2').scale('|')", 'dorian')).toBe("synth('0 2').scale('dorian', 'a|')")
    expect(choose("synth(chord('|'))", 'c3')).toBe("synth(chord('c3', 'major|'))")
    expect(choose('synth(chord("|"))', 'c3')).toBe('synth(chord("c3", "major|"))')
    expect(choose("synth('0 2').scale('|', 'c')", 'dorian')).toBe("synth('0 2').scale('dorian|', 'c')")
    expect(choose("synth('0 2').scale(|, 'c')", "'minor'")).toBe("synth('0 2').scale('minor'|, 'c')")
  })

  it.each(["synth('0 2').scale('|')", "synth(chord('|'))"])('is a song that plays when the first is chosen at %s', marked => {
      const { code, position } = cut(marked)
    const [first] = completionsAt(code, position)
    expect(() => readLiveSong(`${code.slice(0, first?.from)}${first?.insert ?? ''}${code.slice(first?.to)}`)).not.toThrow()
  })

  it('is only the size of a number behind a minus', () => {
    expect(labels("kick('x').vol(-|)")).toEqual([])
    expect(labels("kick('x').pan(-|)")).toEqual(['0.5', '1'])
  })
})

describe('whether something works', () => {
  it.each([
    ["hat('x').open|", 'works'], ["kick('x').open|", 'silent'], ["synth('a4').open|", 'silent'], ["kick('x').model|", 'works'], ["snare('x').model|", 'works'], ["bass('a2').model|", 'missing'], ["clap('x').model|", 'missing'], ["kick('x').algorithm|", 'missing'], ["bus('kick').pitch|", 'silent'],
  ])('is said at %s: %s', (marked, fit) => {
    expect(completions(marked)[0]?.fit).toBe(fit)
    expect(help(marked)?.fit).toBe(fit)
  })
})

describe('help between quotes', () => {
  it.each([
    ["kick('x*|4')", 'text x*4', '*4'], ["kick('x*4|')", 'text x*4', '*4'], ["bass('a2!3| c3')", 'text a2!3 c3', '!3'], ["bass('a2@3| c3')", 'text a2 _ _ c3', '@3'], ["hat('x*8?|')", 'text x*8?', '?'], ["kick('x(3,|8)')", 'text x(3,8)', '(3,8)'], ["bass('<|a2 c3>')", 'text <a2 c3>', '<'], ["bass('a2 [|c3 e3]')", 'text a2 [c3 e3]', '['],
    ["synth('a4').vol('1*|4')", 'text x*4', '*4'],
  ])('explains the mark at %s', (marked, id, part) => {
    const found = help(marked)
    expect(entryOf(id)).toBeDefined()
    expect(found?.id).toBe(id)
    expect(cut(marked).code.slice(found?.from, found?.to)).toBe(part)
  })

  it('explains the instrument at a step, and text of another kind', () => {
    expect(help("kick('x|*4')")?.id).toBe('kick')
    expect(help("kick('|x*4')")?.id).toBe('kick')
    expect(help("sample('a_|b.wav')")?.id).toBe('sample')
    expect(help("bass('a2*|2')")).toMatchObject({ instrument: 'bass', fit: 'works', setting: { text: 'notation' } })
  })
})
