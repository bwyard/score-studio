# Security

## Reporting a problem

Please do not open a public issue. Use **Security → Report a vulnerability** on this repository.

## Supported versions

Only the latest commit on `main`. There are no releases yet.

## What to know

- **A song is a program.** `pnpm play` runs it with your rights, so only play songs you trust.
- The engine reads plans as untrusted text. Its limits are tested with random input.
- `cargo deny` checks every Rust dependency for known problems, licences and origin.
