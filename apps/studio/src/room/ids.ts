type Uuid = ReturnType<Crypto['randomUUID']>

/**
 * Make a random id, version 4 of RFC 9562.
 *
 * Browsers only have `crypto.randomUUID` on pages with a safe address, and the page for songs has none on purpose. Songs
 * use it, and so do the functions they call.
 *
 * @returns The id.
 */
export const randomUUID = (): Uuid => {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  const marked = Array.from(bytes, (byte, i) => {
    if (i === 6) return (byte & 0x0f) | 0x40
    return i === 8 ? (byte & 0x3f) | 0x80 : byte
  })
  const hex = marked.map(byte => byte.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5') as Uuid
}
