# Security

## Reporting a problem
If you find a security issue in Hush, please don't open a public issue. Contact the maintainer privately
(GitHub: @wmitch3ll, via a private security advisory on this repository) with steps to reproduce.
You'll get an answer within a few days.

## What Hush promises
- **Web pages can't control Hush.** Pages run in separate tab webviews with no access to Hush's own commands.
- **No tracking, no accounts.** Hush contacts the sites you visit, the services you turn on (Murmur's relays, Tor, sync, the AI
  assistant's model download), and GitHub for updates and for its lists. The list of dangerous sites is refreshed once a day (not
  while Tor is running) and can be turned off in Settings; every site is checked on your device, so no address is sent anywhere.
- **No dangerous links.** The address bar and tabs refuse `file:`, `javascript:`, `intent:` and app-internal schemes.
- **Private tabs** use a separate, throw-away browser profile (Windows: in-memory; Android: separate profile on WebView 123+).
- **Tor tabs** send everything through Tor. On Windows, name lookups outside Tor are refused by the engine itself. On Android a
  local VPN interface drops everything Hush sends except the Tor connection (if you give the permission it asks for).
  Hush is not Tor Browser: a site can still tell that you use Hush.
- **Always-through-Tor sites** are never contacted outside Tor: not by redirect, not as part of another page. (Android's engine may
  still look up such a name if another page asks for that early.)
- **Downloads on Android** (10 and newer) are done by Hush itself, through Tor in Tor mode, and cookies go only to the site they belong to.
- **Stored data is encrypted** with a key kept by the operating system (Windows DPAPI, Android Keystore).
  Cookies and the web engine's own cache are not covered by this.

## How it's checked
- Unit and interface tests run on every change.
- The real Windows app, and the Android app on an emulator, are started, attacked and searched for traces every week and before
  releases (`tests/device`, workflow "Device tests"), including Tor over the real network with a recording of name lookups.
- `cargo audit` (known-vulnerable Rust libraries) and GitHub CodeQL (static analysis) run on every change and weekly.
- Release files carry a build proof. Check one with `gh attestation verify <file> --repo wmitch3ll/hush`.
- Dependabot opens update pull requests for Rust libraries and build tools.
- Web engines (Microsoft WebView2, Android System WebView) are patched by Windows Update and Google Play.

## Not yet
No independent audit has been done. The Windows installer is not code-signed. Murmur has no forward secrecy.
