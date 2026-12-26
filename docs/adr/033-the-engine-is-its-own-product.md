# ADR 033 — The Engine Is Its Own Product

**Status:** Proposed
**Date:** 2026-12-26

## Context

The engine started as a part of Score Studio, and it still lives in the same repository. By now other programs play its instruments and effects too. They have to pick a commit of an app to get them.

The packages themselves are already apart: nothing in `crates` uses the song language or the app. But nothing keeps it that way, and it is not written down what belongs where. Scales and chords, for example, exist only in the song language, so another program needs a copy.

## Decision

There is one engine, and it is a product of its own. Score Studio is one of the programs that use it.

| | What belongs in it | Test for something new |
|---|---|---|
| **Prime** | Maths: numbers in, numbers out | Does it need to know what an instrument, a song or a style is? Then it is not Prime |
| **Engine** | Instruments, effects, playing notes and bars, scales and chords, and the list of everything that can be set | Would another program that makes music need it too? |
| **Score Studio** | The song language, the editor, the app | Everything about writing and playing songs |

- The engine uses Prime, and nothing of Score Studio. A test checks that.
- What both sides need is data that the engine gives out: the format of a bar, and the list of instruments and settings. The others read it and keep no copy.
- There is no second engine. A sound would be built twice and drift apart.

## Order

1. The line is written down and checked, in this repository.
2. Scales, chords and note names move to the engine.
3. The engine gives out one list of its instruments and settings. The song language, the app and other programs read it.
4. The engine moves to a repository of its own, with versions and a roadmap. That comes after the app is in `main`, because moving the files under it would cause many conflicts.

## Consequences

- Other programs can depend on a version instead of a commit.
- A new instrument that is also a word in the song language takes two pull requests and a release in between, once the engine has moved. Step 3 keeps the second one small.
- `fixtures` holds data of both sides. Before step 4, each file has to go to the side that makes it.
- The tests that play the example songs stay with the songs.
