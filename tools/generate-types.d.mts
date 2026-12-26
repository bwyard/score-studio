export type SchemaFile = { readonly schema: string; readonly name: string; readonly constant: string; readonly output: string }
export declare const SCHEMAS: ReadonlyArray<SchemaFile>
export declare const generateTypes: (file: SchemaFile) => Promise<string>
