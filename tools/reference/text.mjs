// Sentences from comments, and objects without empty fields.

/** Lists that are always there, also when they are empty. */
const ALWAYS = ['takes', 'examples']

/** An object without the fields that say nothing. */
export const compact = fields => Object.fromEntries(Object.entries(fields).filter(([name, value]) =>
  ALWAYS.includes(name) || (value !== undefined && value !== false && !(Array.isArray(value) && value.length === 0))))

/** Comments escape `>`, which data does not need. */
export const tidy = text => text.replaceAll('\\>', '>').replace(/\s*\n\s*/g, ' ').trim()

/** The first sentence. The dots of "e.g." end none. */
const SENTENCE = /^[\s\S]*?(?<!\be\.g|\bi\.e)[.!?](?=\s+[A-Z`]|\s*$)/

export const inSentences = text => {
  const first = SENTENCE.exec(text)?.[0] ?? text
  return { what: tidy(first), more: text.slice(first.length).replaceAll('\\>', '>').trim() || undefined }
}

export const asSentence = text => `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, '')}.`
