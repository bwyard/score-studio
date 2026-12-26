/** What a key does. */
export type Action = 'run' | 'stop' | 'panic' | 'new' | 'open' | 'save' | 'saveAs' | 'keys'

/** A key, always pressed together with Ctrl, or Cmd on a Mac, unless it is one that types nothing. */
export type Shortcut = {
  readonly action: Action
  readonly about: string
  readonly key: string
  /** What the key gives together with Shift, on the keyboards that have it there. */
  readonly shifted?: ReadonlyArray<string>
  readonly shift?: true
  readonly alone?: true
}

/** Every key of the app, in the order they are explained. */
export const SHORTCUTS: ReadonlyArray<Shortcut> = [
  { action: 'run', about: 'Play, or play the edit from the next bar', key: 'Enter' },
  { action: 'stop', about: 'Stop, with a short fade', key: '.' },
  { action: 'panic', about: 'Silence at once', key: '.', shift: true, shifted: ['>', ':'] },
  { action: 'open', about: 'Open a song', key: 'o' },
  { action: 'save', about: 'Save', key: 's' },
  { action: 'saveAs', about: 'Save as another file', key: 's', shift: true },
  { action: 'new', about: 'New song', key: 'n' },
  { action: 'keys', about: 'Show these keys', key: 'F1', alone: true },
]

/** The parts of a keyboard event that count. */
export type Pressed = Pick<KeyPress, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>
type KeyPress = {
  readonly key: string
  readonly ctrlKey: boolean
  readonly metaKey: boolean
  readonly shiftKey: boolean
  readonly altKey: boolean
}

const isPressed = ({ key, ctrlKey, metaKey, shiftKey, altKey }: Pressed, isMac: boolean) => (shortcut: Shortcut): boolean => {
  const [main, other] = isMac ? [metaKey, ctrlKey] : [ctrlKey, metaKey]
  // What the key says, and not where it is: that is another letter on another keyboard.
  const isKey = [shortcut.key, ...shortcut.shifted ?? []].some(one => one.toLowerCase() === key.toLowerCase())
  return isKey && main === (shortcut.alone !== true) && !other && !altKey && shiftKey === (shortcut.shift === true)
}

/**
 * Find what a key does.
 *
 * @param pressed - The event of the key.
 * @param isMac - Whether it is a Mac, where Cmd takes the place of Ctrl.
 * @returns The action, or `undefined` when the key is not one of ours.
 */
export const actionFor = (pressed: Pressed, isMac: boolean): Action | undefined => SHORTCUTS.find(isPressed(pressed, isMac))?.action

/**
 * Say which keys an action has.
 *
 * @param action - The action.
 * @param isMac - Whether it is a Mac.
 * @returns The keys to press together, e.g. `['Ctrl', 'Shift', 'S']`.
 */
export const keysOf = (action: Action, isMac: boolean): ReadonlyArray<string> => SHORTCUTS.filter(shortcut => shortcut.action === action)
  .flatMap(({ key, shift, alone }) => [
    ...(alone === true ? [] : [isMac ? 'Cmd' : 'Ctrl']), ...(shift === true ? ['Shift'] : []), key.length === 1 ? key.toUpperCase() : key,
  ])
