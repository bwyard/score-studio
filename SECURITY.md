# Security

## Reporting a problem

Please do not open a public issue. Use **Security → Report a vulnerability** on this repository.

## Supported versions

Only the latest commit on `main`. There are no releases yet.

## What to know

- **A song is a program.** `pnpm play` runs it with your rights, so only play songs you trust.
- **The window protects you from a song by accident and from most on purpose.** A song runs in a worker of a page
  without an address. It reaches no files, no network, no other page and none of the app's commands, and what it says is
  checked before it is used. A song that never ends or never stops talking is closed, and the music goes on.
- **What the window does not protect against:** a hole in the browser that shows it (WebView2 or WebKit), and a song that
  uses a lot of the processor or memory, which can slow the computer down. A song can name any sound file on the drives of
  this computer. It is played but the song never sees what is in it. Files on other computers
  are not opened, also not through a link, unless you gave such a folder a drive letter or mounted it.
- The window only opens and writes files that you chose in a dialog of the system, and one copy of unsaved work.
- The engine reads plans as untrusted text. Its limits are tested with random input.
- `cargo deny` checks every Rust dependency for known problems, licences and origin.
