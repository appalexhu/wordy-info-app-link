# get.wordy.info

The page Wordy's social bio links and creator links point to. It gets people out of TikTok's (Instagram's, …) in-app browser and into the App Store / Google Play, and records where they came from.

Single static page, no build step: `index.html` (markup, CSS, logic), `i18n.js` (31 languages), `assets/`, `_redirects` (every path serves `index.html`).

## Links

| Who | Link |
|---|---|
| Our own bios (TikTok, Instagram, …) | `https://get.wordy.info/` |
| A creator / influencer | `https://get.wordy.info/<handle>` e.g. `https://get.wordy.info/boroka` |
| Same creator, platform pinned | `https://get.wordy.info/boroka?p=ig` (`tt`, `ig`, `yt`, `fb`, `th`, `sc`) |

Old links keep working:
- `get.wordy.info` with `?c=`, `?campaign=`, `?p=ig&i=<handle>`, `?platform=&influencer=`, plus the old `pid=Social_<platform>`, `af_channel=` (both set the platform) and `af_ad=` (passed to AppsFlyer).
- Old campaign names that had the platform in them map to one handle (`ALIAS` in `index.html`): `speakeasymatyastt/yt/fb` → `speakeasymatyas`, `napiangoltt`/`napiangol` → `napi.angol`.
- `wordy.appalex.hu` (the 2025 page, repo `appalexhu/wordy-tiktok-app-url`, GitHub Pages) redirects here with its query string.
- AppsFlyer short links (`app.wordy.info/0206/…`, `go.appalex.hu/0206/…`, `appwordy.onelink.me/0206/…`) still go straight to the stores; they don't pass through this page.

Any handle works without registering it. `REG` in `index.html` only sets the type: `owned` (our accounts), `ugc` (Wordy creator-program accounts), everyone else is `influencer`.

## What each visitor gets

| Visitor | Page does |
|---|---|
| iPhone, inside TikTok/Instagram/… | Purple button is a real App Store link: press and hold → **Open Link** leaves the in-app browser. A plain tap tries `itms-apps://`; if the app swallows it, the button shakes and asks for a long-press. "Not opening?" shows the ⋯ → Open in browser route and Copy link. |
| Instagram / Facebook / Messenger / Threads (iPhone and Android) | These in-app browsers don't block the store: the AppsFlyer click is sent on load and the store opens right away (`af_sub4=auto_inapp`). If the page is still visible 2.5 s later, the normal guide stays and PostHog gets `escape_auto_stuck`. |
| Android, inside an app | `intent://` straight into the Google Play app; if that fails, the help opens and there's an "Open in Chrome" button. |
| Safari / Chrome | Redirects through the AppsFlyer OneLink after ~1 s. |
| Desktop | QR code + both store buttons. |

Test any mode on a computer: `?mod=ios-app|android-app|ios|android|desktop`, optional `&app=instagram`, `&lang=en`. Nothing navigates in test mode; links and events are printed to the console.

## Measurement

**AppsFlyer** (OneLink template `0206`, domain `app.wordy.info`), same parameters on every path:

| Param | Value |
|---|---|
| `pid` | `owned_social` / `ugc` / `influencer` |
| `c` | handle (or `bio` for the plain link) |
| `af_channel` | platform: `?p=` or the detected in-app browser (`tiktok`, `instagram`, …), else `web` |
| `af_sub1` | handle |
| `af_sub2` | in-app browser (`tiktok`, `instagram`, `webview`, `none`) |
| `af_sub3` | page mode (`ios-app`, `android-app`, `ios`, `android`, `desktop`) |
| `af_sub4` | how the store was opened (`long_press`, `itms_apps`, `intent`, `auto_redirect`, …) |
| `deep_link_value` | `ref_<handle>` (for showing the creator in the app later) |

- iOS in-app: the store link is direct, so the click is recorded separately with `https://app.wordy.info/0206?…&redirect=false` on press. AppsFlyer then matches the install probabilistically.
- Android in-app: the Play intent carries the same parameters in `referrer=` (Play Install Referrer), plus the `redirect=false` click.
- Safari/Chrome: the visitor goes through the OneLink itself.

**PostHog** (EU, the app's project, anonymous, no person profiles): `escape_view`, `escape_store_click {method}`, `escape_help {reason}`, `escape_copy`, `escape_success`, `escape_auto_stuck`, each with `handle`, `link_type`, `channel`, `inapp`, `escape_mode`, `lang`. This counts visits and taps even when AppsFlyer files the install as organic.

**Apple campaign links:** every App Store link carries `pt=127250705` (Appalex provider token) and `ct=<handle>_<platform>` (max 30 chars, dots become `_`). Results: App Store Connect → Analytics → Acquisition → Campaigns, once a campaign has 5+ installs.

## Tests

```sh
node --test tests/*.test.mjs
```

Needs Node 22 or newer (the Chrome test uses the built-in `WebSocket`) and a Chrome, Chromium or Brave install.

- `tests/static.test.mjs`: every language has the English keys and placeholders, every `data-i` key exists, the head script parses handles, platforms, old parameters and in-app browsers.
- `tests/page.test.mjs`: headless Chrome (`CHROME=` to override the path) opens the page on 127.0.0.1 in every mode and checks the App Store / Play / OneLink links, AppsFlyer parameters and events, and all 31 languages. Every other host is unreachable, so nothing reaches AppsFlyer, PostHog or Apple. `SHOTS=<dir>` saves a full-size screenshot per mode.

The tests are not deployed (`deploy.sh` copies only the site files).

## Deploy

The Netlify site `teal-fox-9edb54` (get.wordy.info) is not connected to GitHub; pushing does not deploy. Deploy only the site files:

```sh
./deploy.sh          # draft URL for testing
./deploy.sh --prod   # live
```
