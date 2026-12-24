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
  readonly groups: ReadonlyArray<{ readonly title: string; readonly summary: string; readonly methods: ReadonlyArray<Documented> }>
  readonly functions: ReadonlyArray<Documented>
}
export declare const readComments: () => Comments
export declare const runExample: (code: string) => ReadonlyArray<unknown>
export declare const runItem: (item: Documented, code: string) => ReadonlyArray<unknown>
/** What an example makes without a value, and with the default that the page says it has. */
export declare const leavingOut: (item: Documented, functions: ReadonlyArray<Documented>) => ReadonlyArray<{ readonly parameter: string; readonly without: unknown; readonly given: unknown }>
export declare const generateDocs: () => Readonly<Record<string, string>>
export declare const missingFromPages: (comments: Comments) => ReadonlyArray<string>
