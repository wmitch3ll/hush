// Hush promises a complete list of what it connects to. This finds every host the code names and checks that the list has it.
const fs = require('fs'), path = require('path');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? (/vendor|gen|target|installer|icons|lists/.test(e.name) ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]);
const files = [...walk('src-tauri/src'), ...walk('src-tauri/android-plugin'), ...walk('ui')].filter(f => /\.(rs|js|kt|html)$/.test(f));
const x = fs.readFileSync('ui/extras.js', 'utf8'), a = x.indexOf('const NET = ['), policy = x.slice(a, x.indexOf('const privacyHTML', a) + 6000);
// Not contacted by Hush itself: search engines and sites you open, links shown to you, addresses in tests and examples.
const OK = /(^|\.)(example(\.\w+)?|invalid|test|local|internal|localhost|w3\.org)$|^(en\.wikipedia\.org|www\.(amazon|google|reddit|imdb|wolframalpha|ebay)\.com|stackoverflow\.com|duckduckgo\.com|search\.brave\.com|www\.startpage\.com|www\.ecosia\.org|chromewebstore\.google\.com|console\.groq\.com|bsky\.app|www\.openstreetmap\.org|m\.youtube\.com|www\.youtube\.com|site\.com|cdn\.site\.com|news\.site|a\.com|x\.com|x\.org|github\.com\.evil\.com|intranet|user|x|github|relay)$|^\d+\.\d+/;
let bad = 0; const seen = new Set();
for (const f of files) { let s = fs.readFileSync(f, 'utf8'); if (f.endsWith('extras.js')) s = s.slice(0, a) + s.slice(x.indexOf('const privacyHTML', a));
  if (f.endsWith('.rs')) { s = s.replace(/#\[cfg\(test\)\][\s\S]*?\n\}\n/g, ''); }
  for (const m of s.matchAll(/(?:(?:https?|wss?):\/\/|['\"`]stun:)([a-z0-9][a-z0-9.-]*[a-z0-9])/gi)) { const h = m[1].toLowerCase(); if (seen.has(h) || !h.includes('.') && !OK.test(h)) continue; seen.add(h);
    if (!OK.test(h) && !policy.includes(h)) { bad++; console.log('FAIL not in the privacy policy: ' + h + ' (' + f + ')'); } } }
// Echo's list of public servers is written without https://, so check it by itself.
for (const h of fs.readFileSync('src-tauri/src/msgnet.rs', 'utf8').match(/PUBLIC_FEED_HOSTS: [^=]*= &\[(.*?)\];/s)[1].match(/[a-z0-9.-]+\.[a-z]+/g)) if (!policy.includes(h)) { bad++; console.log('FAIL not in the privacy policy: ' + h); }
// The patched web-view library is really the one in use, and still has the line that keeps crash dumps from Microsoft.
const lock = fs.readFileSync('src-tauri/Cargo.lock', 'utf8').match(/name = "wry"\nversion = "[^"]+"\n(source)?/), wv = fs.readFileSync('src-tauri/vendor/wry/src/webview2/mod.rs', 'utf8');
if (!lock || lock[1] || !/^\s*options\.set_is_custom_crash_reporting_enabled\(true\);/m.test(wv)) { bad++; console.log('FAIL the patched wry is not in use'); }
console.log((bad ? 'FAIL' : 'ok  ') + ' every host the code names is in the privacy policy (' + seen.size + ' checked)'); process.exit(bad ? 1 : 0);
