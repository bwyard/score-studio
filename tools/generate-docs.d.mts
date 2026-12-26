export type Option = {
  readonly name: string
  readonly about: string
  readonly optional: boolean
  /** Its default. */
  readonly usual?: unknown
  readonly range?: readonly [number, number]
  readonly isNumber?: boolean
  readonly choices?: ReadonlyArray<string | number | boolean>
}
export type Documented = {
  readonly name: string
  readonly options: ReadonlyArray<Option>
  readonly isLive?: boolean
  readonly file: string
  readonly summary: string
  readonly parameters: ReadonlyArray<{ readonly name: string; readonly optional: boolean }>
  readonly params: ReadonlyArray<{ readonly name: string; readonly about: string }>
  readonly examples: ReadonlyArray<string>
}
export type Comments = {
  readonly groups: ReadonlyArray<{ readonly instrument?: string; readonly title: string; readonly summary: string; readonly methods: ReadonlyArray<Documented> }>
  readonly functions: ReadonlyArray<Documented>
}
import type { CallExpression } from 'typescript'
/** The first example, and what is around the call in it. */
export declare const placeOf: (item: { readonly name: string; readonly examples: ReadonlyArray<string> }) => { readonly call: CallExpression } | undefined
/** The values of a call with another one in some place. */
export declare const valuesWith: (call: CallExpression, place: number, value: string) => ReadonlyArray<string>
export declare const readComments: () => Comments
export declare const runExample: (code: string) => ReadonlyArray<unknown>
export declare const runItem: (item: Documented, code: string) => ReadonlyArray<unknown>
/** What an example makes without a value, and with the default that the page says it has. */
export declare const leavingOut: (item: Documented, functions: ReadonlyArray<Documented>) => ReadonlyArray<{ readonly parameter: string; readonly without: unknown; readonly given: unknown }>
/** What the first example of a command sends to the engine in 16 bars, with the command and without it. */
export declare const leavingItOut: (item: Documented) => { readonly written: ReadonlyArray<string>; readonly without: ReadonlyArray<string> }
/** Every option with the pairs that must and must not sound the same. */
export declare const optionTrials: (comments: Comments) => Readonly<Record<string, unknown>>
export declare const generateDocs: () => Readonly<Record<string, string>>
export declare const missingFromPages: (comments: Comments) => ReadonlyArray<string>
