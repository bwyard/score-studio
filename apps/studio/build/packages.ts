import { fileURLToPath } from 'node:url'

const packages = fileURLToPath(new URL('../../../packages', import.meta.url)).replaceAll('\\', '/')

/** The packages of this repository, from their source. */
export const songPackages = [
  { find: /^@score\/studio\/room$/, replacement: `${packages}/studio/src/room/index.ts` },
  { find: /^@score\/([a-z-]+)$/, replacement: `${packages}/$1/src/index.ts` },
]
