# Score Studio

Live coding for electronic music. Songs are JavaScript, sound is computed in Rust.

This is the new home of [Score](https://github.com/bwyard/score). It is early: a song can be turned into a plan for each bar, and nothing makes sound yet. To make music today, use the original.

```
song.js → DSL → resolver → BarPlan → engine (Rust) → speakers
          JavaScript        JSON      not built yet
```

A song is a function of time. The resolver asks it what happens in a bar and gets the same answer every time, in any order.

## What is here

| Folder | What it does |
|---|---|
| `packages/dsl`, `pattern`, `math`, `musical`, `effects` | What songs import. Moved from the original repository |
| `packages/instruments` | The list of instruments and how each one plays |
| `packages/resolver` | Turns a song and a bar number into a `BarPlan` |
| `packages/bar-plan`, `crates/score-plan` | `BarPlan` types for TypeScript and Rust |
| `schema/bar-plan.schema.json` | The `BarPlan` format. Both sets of types are generated from it |
| `examples` | Songs |
| `fixtures` | Reference data for tests. JSON only, no audio |

[ADR 032](docs/adr/032-rust-engine-svelte-studio.md) explains why the port exists and the order of work. [Resolver differences](docs/resolver.md) lists where songs play differently from the original.

## Working on it

Needs Node 22+, pnpm 10 and Rust.

```
pnpm install
pnpm typecheck && pnpm lint && pnpm test
cargo test
```

After changing the schema, run `pnpm generate`. After an intended change to plans, run `pnpm vitest run -u` and read the diff in `fixtures/plans`.

## License

Apache 2.0. See [LICENSE](LICENSE).
