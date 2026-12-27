import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cases, playedByCommandLine } from '../../../packages/studio/tests/performances.ts'
import type { Step } from '../../../packages/studio/tests/performed.ts'

export type Performance = { readonly name: string; readonly code: string; readonly folder: string; readonly steps: ReadonlyArray<Step> }

declare module 'vitest/browser' {
  interface BrowserCommands {
    songCases: () => Promise<ReadonlyArray<Performance>>
    commandLine: (byApp: ReadonlyArray<ReadonlyArray<string>>) => Promise<ReadonlyArray<ReadonlyArray<string>>>
  }
}

const state: { folder?: string } = {}
const folderOf = (index: number): string => join(state.folder ?? '', String(index))

/** Every performance to compare, for the browser, which has no files. */
export const songCases = (): ReadonlyArray<Performance> => {
  state.folder = mkdtempSync(join(tmpdir(), 'score-window-'))
  return cases.map(({ name, code, steps }, i) => ({ name, code, steps, folder: folderOf(i) }))
}

/** What the command line sends for each of them. */
export const commandLine = (_: unknown, byApp: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<ReadonlyArray<string>> => {
  try {
    return playedByCommandLine(byApp, folderOf)
  } finally {
    if (state.folder !== undefined) rmSync(state.folder, { recursive: true, force: true })
  }
}
