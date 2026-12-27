# Gaeilge

Origin: 2026-12-27, a spoken idea: a simple Irish translator you talk to, in spoken Connemara style, then a home screen widget with the phrases used a lot.

- `page.html`: the translator page. It runs as a Claude artifact (it needs Claude for translations and voice), not on GitHub Pages.
- `widget.js`, `widget.json`: the Android home screen widget, also a Claude artifact.

These are copies of the source. The live versions are the artifacts.

Change, 2026-12-27: smaller, with a golden triskele as the button for a new phrase.

Change, 2026-12-27: only the triskele shows, like an app symbol. Tap it to say something; the answer closes by a tap or after 5 minutes.

Added, 2026-12-27: `index.html`, the icons and the manifest are a home screen icon, the triskele with no background, that opens the translator page. A widget cannot do this: it always has a ground, and it cannot open claude.ai.

Change, 2026-12-27: the page gives the expression, not a direct translation: one main casual way, read aloud, and two others underneath.
