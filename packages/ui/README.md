# @score/ui

The elements the screen of Score is made of. They know nothing about songs, the engine or Tauri: they take props and
call back.

- `src/theme.css`: every colour, size and font, as custom properties. The only place for them.
- `src/sparks`: single elements, on [bits-ui](https://bits-ui.com) where behaviour is hard to get right.
- `src/glyphs`: small groups of sparks. `icons.ts` is the only module that imports icons.
- `src/test`: tests in a real browser, with an accessibility check of every state.

A layer only imports from the ones above it in this list.

The sparks and glyphs come from a component library by the same owner, which is under the MIT licence. Its notice is in
[LICENSE-MIT](LICENSE-MIT). Everything else is under the licence of this repository.
