export type Documented = {
  readonly name: string
  readonly file: string
  readonly summary: string
  readonly parameters: ReadonlyArray<{ readonly name: string }>
  readonly params: ReadonlyArray<{ readonly name: string; readonly about: string }>
  readonly examples: ReadonlyArray<string>
}
export type Comments = {
  readonly groups: ReadonlyArray<{ readonly title: string; readonly summary: string; readonly methods: ReadonlyArray<Documented> }>
  readonly functions: ReadonlyArray<Documented>
}
export declare const readComments: () => Comments
export declare const runExample: (code: string) => ReadonlyArray<unknown>
export declare const generateDocs: () => Readonly<Record<string, string>>
export declare const missingFromPages: (comments: Comments) => ReadonlyArray<string>
