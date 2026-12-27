import { randomUUID } from './ids.js'

// The packages use it while they load, so this has to be imported before them.
if (!('randomUUID' in crypto)) Object.defineProperty(crypto, 'randomUUID', { value: randomUUID })
