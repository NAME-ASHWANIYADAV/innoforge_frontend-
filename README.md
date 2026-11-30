# INNOFORGE — Console (Frontend)

> **Every task convicted, never trusted.**

The operational workspace of **INNOFORGE**, a coding-task factory built for
the **Innodata AI Hackathon 2026 (Track 1: Coding Task Factory)** by Team
**GreenByte**. A zero-dependency, hash-routed single-page app: no framework,
no bundler, no build step — plain scripts a browser loads in order. Every
number on screen is fetched live from the backend's signed artifacts; the
console holds no data of its own.

**Backend:** the `innoforge_backend` repository (read-only JSON API over
GAUNTLET's certificates, ledgers, and claims).

---

## Pages

| Route | What you see |
|-------|--------------|
| `#/home` | Workspace — system health, KPIs, the pipeline funnel, recent activity, and what needs attention |
| `#/pipeline` | One filterable candidate table over the whole funnel, with a detail drawer per candidate |
| `#/task/<id>` | A certificate as a stamped dossier: gate checklist with measured values vs thresholds, difficulty band, probes, mutant audit, determinism matrix, live rollout transcripts |
| `#/repos` | Each codebase's conviction record (pinned commit, census, quarantine) |
| `#/runs` | Run history (read-only in the cloud demo) |
| `#/ledger` | Every candidate ever tried, taxonomy-coded |
| `#/claims` | Every headline claim beside its independent recomputation from the artifacts, and the verdict |
| `#/method` | All seven pipeline stages with their live thresholds |
| `#/settings` | The three config files, searchable. Read-only: there is no write endpoint, so the console offers no fake editing |

## Architecture

```
index.html        shell markup + the script/stylesheet load order
config.js         one setting: window.INNOFORGE_API_BASE (backend URL)

tokens.css        design tokens - the single source of truth for colour,
                  type, spacing, radius and motion. Three tiers:
                  primitives -> semantics -> component tokens.
app.css           the application shell: rail, top bar, content column
components.css    the component layer
components.js     the component system every page is built from
onboarding.js/css first-run welcome and the interactive product tour

app.js            shell: DOM helpers, fetch, router, navigation, command
                  palette, toasts, the Lucide icon set
pages/*.js        one module per route, each registering VIEWS.<key>
pages/*.css       page-scoped styles, tokens only
boot.js           loaded last, once every page has registered its route
fonts/            self-hosted IBM Plex (3 woff2, 75 KB)
```

No npm, no CDN, no external fonts or scripts: the console renders entirely
from these files plus the backend's JSON. The load order in `index.html` is
the whole build system.

### House rules

- A page renders only fields the backend actually returns. Where the data is
  thinner than the design would like, the page says so in an empty state
  rather than inventing a number.
- Components read the semantic token layer, never a raw colour or an
  off-scale size.
- The shell owns the page header, breadcrumb and title; a page starts at its
  first real content.
- Every empty state says what the section is, why it is empty, and what to do
  next.

## Configure

Point the frontend at a backend in `config.js`:

```js
window.INNOFORGE_API_BASE = "https://<your-backend>.onrender.com";
```

Use `""` when the backend serves this frontend from the same origin.

## Run locally

Any static file server works:

```
python -m http.server 5173
# open http://127.0.0.1:5173
```

Accessibility and responsiveness are verified rather than assumed: every
route is checked for horizontal overflow at 360 / 390 / 768 / 1024 / 1280 /
1440, the rail becomes a drawer below 1024, detail drawers become bottom
sheets below 720, and touch targets meet 44px under `pointer: coarse`.

## Deploy (Vercel)

Import the repository — framework preset **Other**, no build command, output
directory `/`. Pushing to `main` redeploys automatically.

## The project behind it

GAUNTLET convicts generated coding tasks instead of trusting them: features
invented in a cleanroom by three isolated AI roles, then proven by execution —
blind cross-validation, mutation testing, 30-run determinism, difficulty
calibration, and the official Harbor 0.25 judging matrix (nop 0.0 / oracle 1.0)
run before submission. The certificate is the product; this console is where
you read it.
