# CLAUDE.md

get.wordy.info: the in-app-browser escape page for Wordy's bio and creator links. See README.md for the link scheme, per-platform behavior and the AppsFlyer/PostHog parameters.

- No build step: `index.html` (CSS + logic inline), `i18n.js` (texts per language, same keys as `en`; `openLink` must equal the iOS link-menu item in that language), `assets/`, `_redirects`.
- Preview locally with any static server that falls back to `index.html`; force a mode with `?mod=ios-app|android-app|ios|android|desktop&app=…&lang=…` (test mode never navigates and logs links/events to the console).
- The iOS CTA must stay a direct `apps.apple.com` link with passive pointer listeners and `-webkit-touch-callout:default`, otherwise the long-press "Open Link" menu stops appearing.
- Tests: `node --test tests/*.test.mjs` (Node 22+; offline checks + headless Chrome per mode, external hosts blocked). Run them after every change to `index.html` or `i18n.js`.
- Deploy with `./deploy.sh` (draft) or `./deploy.sh --prod`; the Netlify site is not connected to GitHub. Production deploys only with Sanyi's explicit go.
