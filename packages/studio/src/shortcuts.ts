/** What a key does. */
export type Action = 'run' | 'stop' | 'panic' | 'new' | 'open' | 'save' | 'saveAs' | 'keys' | 'explain' | 'guide'

/** A key, always pressed together with Ctrl, or Cmd on a Mac, unless it is one that types nothing. */
export type Combination = { readonly key: string; readonly shift?: true; readonly alone?: true }

/** What an action does, and its keys. The first is the one to show when there is little room. */
export type Shortcut = { readonly action: Action; readonly about: string; readonly keys: readonly [Combination, ...ReadonlyArray<Combination>] }

/**
 * Every key of the app, in the order they are explained.
 *
 * Some keyboards need Shift for a dot, so what stops the sound also has a key that is the same on all of them.
 */
export const SHORTCUTS: ReadonlyArray<Shortcut> = [
  { action: 'run', about: 'Play, or play the edit from the next bar', keys: [{ key: 'Enter' }] },
  { action: 'stop', about: 'Stop, with a short fade', keys: [{ key: '.' }, { key: 'F8', alone: true }] },
  { action: 'panic', about: 'Silence at once', keys: [{ key: '.', shift: true }, { key: 'F8', shift: true, alone: true }] },
  { action: 'open', about: 'Open a song', keys: [{ key: 'o' }] },
  { action: 'save', about: 'Save', keys: [{ key: 's' }] },
  { action: 'saveAs', about: 'Save as another file', keys: [{ key: 's', shift: true }] },
  { action: 'new', about: 'New song', keys: [{ key: 'n' }] },
  { action: 'explain', about: 'Say what the word by the cursor does', keys: [{ key: 'F2', alone: true }] },
  { action: 'guide', about: 'Open the guide, at the word by the cursor', keys: [{ key: 'F2', shift: true, alone: true }] },
  { action: 'keys', about: 'Show these keys', keys: [{ key: 'F1', alone: true }] },
]

/** The parts of a keyboard event that count. */
export type Pressed = {
  /** What the key gives. */
  readonly key: string
  /** Where it is. */
  readonly code: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
}

type Given = { readonly key: string; readonly shift: boolean }

const isOfAnotherScript = (key: string): boolean => /^\p{L}$/u.test(key) && !/\p{Script=Latin}/u.test(key)

/** Whether it is the key with the dot, together with Shift. That gives `>` on most keyboards and `:` on many others. */
const isShiftedDot = ({ key, code }: Pressed): boolean => (key === '>' && ['Period', 'KeyE'].includes(code)) || (key === ':' && code === 'Period')

/**
 * What a key means: what it says, and not where it is, because that is another letter on another keyboard. Letters of
 * other scripts count as the Latin ones that are printed beside them.
 */
const meant = (pressed: Pressed): Given => {
  const { key, code, shiftKey } = pressed
  if (isOfAnotherScript(key)) return { key: code === 'Period' ? '.' : code.replace(/^Key/, ''), shift: shiftKey }
  if (key === '.' && code !== 'Period') return { key, shift: false }
  return { key: shiftKey && isShiftedDot(pressed) ? '.' : key, shift: shiftKey }
}

const isPressed = (pressed: Pressed, isMac: boolean): ((shortcut: Shortcut) => boolean) => {
  const { ctrlKey, metaKey, altKey } = pressed
  const [main, other] = isMac ? [metaKey, ctrlKey] : [ctrlKey, metaKey]
  const given = meant(pressed)
  return ({ keys }) => !other && !altKey && keys.some(({ key, shift = false, alone = false }) =>
    key.toLowerCase() === given.key.toLowerCase() && shift === given.shift && main === !alone)
}

/**
 * Find what a key does.
 *
 * @param pressed - The event of the key.
 * @param isMac - Whether it is a Mac, where Cmd takes the place of Ctrl.
 * @returns The action, or `undefined` when the key is not one of ours.
 */
export const actionFor = (pressed: Pressed, isMac: boolean): Action | undefined => SHORTCUTS.find(isPressed(pressed, isMac))?.action

/** On a Mac, the F keys change the light and the volume unless Fn is pressed as well. */
const firstOf = (isMac: boolean, isAlone: boolean): ReadonlyArray<string> => {
  if (isAlone) return isMac ? ['Fn'] : []
  return [isMac ? 'Cmd' : 'Ctrl']
}

const wordsFor = (isMac: boolean) => ({ key, shift, alone }: Combination): ReadonlyArray<string> =>
  [...firstOf(isMac, alone === true), ...(shift === true ? ['Shift'] : []), key.length === 1 ? key.toUpperCase() : key]

/**
 * Say which keys an action has.
 *
 * @param action - The action.
 * @param isMac - Whether it is a Mac.
 * @returns Each way to do it, with the keys to press together, e.g. `[['Ctrl', 'Shift', 'S']]`.
 */
export const keysOf = (action: Action, isMac: boolean): ReadonlyArray<ReadonlyArray<string>> =>
  SHORTCUTS.filter(shortcut => shortcut.action === action).flatMap(({ keys }) => keys.map(wordsFor(isMac)))
