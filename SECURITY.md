# Security

## Reporting a problem
If you find a security issue in Hush, please don't open a public issue. Contact the maintainer privately
(GitHub: @wmitch3ll, via a private security advisory on this repository) with steps to reproduce.
You'll get an answer within a few days.

## What Hush promises
- **Web pages can't control Hush.** Pages run in separate tab webviews with no access to Hush's own commands.
- **No tracking, no accounts, no analytics.** Settings › About lists everything Hush connects to. `tests/privacy.test.js` fails the
  build if the code names a host that isn't in that list. Every site is checked against the list of dangerous sites on your device.
  The web engine is made by someone else: WebView2 still sends Microsoft its "required diagnostic data" (Hush turns off its crash
  reports, SmartScreen and password saving), and Android's Safe Browsing may send Google part of a suspicious address's fingerprint
  outside Tor mode (Hush opts out of its usage statistics).
- **What Murmur's relays can see.** Always through Tor, never contents or who wrote a message. A relay sees which Hush ID a message is
  for, its size and its time. Your inbox, outgoing messages, Echo reading and encrypted backup use separate connections and Tor
  routes, so a relay can't tie them together directly; someone watching timing for long enough still might.
- **Photos and phone videos** lose their location and camera details before they are sent. Other files are sent as they are.
- **Private screens.** On Windows, private and Tor tabs, the Vault, Murmur and Echo are kept out of screenshots, screen sharing and
  Recall. On Android the Vault, Murmur and Echo are; private and Tor tabs are only kept out of the recent-apps view. A camera, or malware running on the device, still sees the screen.
- **Web pages run in a process of their own.** On Windows the engine does this per site. On Android (WebView 123+) pages use their own
  profile and process, so a page that crashes or is taken over by an attacker isn't in the same memory as Murmur and the Vault.
- **Strangers get little room.** At most 100 people you haven't accepted can write to you, 10 short messages each, without files, read
  receipts or more than one notification a minute. Names that look like a friend's (or yours) are pointed out.
- **Sealed messages expire.** They ask relays to delete them after 30 days. A dishonest relay can ignore that.
- **No dangerous links.** The address bar and tabs refuse `file:`, `javascript:`, `intent:` and app-internal schemes.
- **Private tabs** use a separate, throw-away browser profile (Windows: in-memory; Android: separate profile on WebView 123+).
- **Tor tabs** send everything through Tor. On Windows, name lookups outside Tor are refused by the engine itself. On Android a
  local VPN interface drops everything Hush sends except the Tor connection (if you give the permission it asks for).
  Hush is not Tor Browser: a site can still tell that you use Hush.
- **Always-through-Tor sites** are never contacted outside Tor: not by redirect, not as part of another page, its frames or its
  background scripts. (The engine may still look up the name early: on Android if a page asks for that, on Windows only until Hush is
  restarted after the site was added.)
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
