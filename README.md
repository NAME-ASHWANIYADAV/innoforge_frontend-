# INNOFORGE — Console (Frontend)

> **Every task convicted, never trusted.**

The operational workspace of **INNOFORGE**, a coding-task factory built for
the **Innodata AI Hackathon 2026 (Track 1: Coding Task Factory)** by Team
**GreenByte**. A zero-dependency, hash-routed single-page app: three files,
no framework, no build step — every number on screen is fetched live from
the backend's signed artifacts.

**Backend:** the `innoforge_backend` repository (read-only JSON API over
GAUNTLET's certificates, ledgers, and claims).

---

## Pages

| Route | What you see |
|-------|--------------|
| `#/home` | Workspace — audited stat tiles (read from `claims.yaml`, never typed) |
| `#/pipeline` | The conviction queue: certified tasks, candidates, rejects by reason |
| `#/task/<id>` | A certificate as a stamped dossier: gate checklist with measured values vs thresholds, difficulty band, probes, mutant audit, determinism matrix, live rollout transcripts |
| `#/repos` | Each codebase's conviction record (pinned commit, census, quarantine) |
| `#/runs` | Run history (read-only in the cloud demo) |
| `#/ledger` | Every candidate ever tried, taxonomy-coded |
| `#/claims` | The audited claims table |
| `#/method` | All seven pipeline stages with their live thresholds |
| `#/settings` | The control surface read from the config files |

## Architecture

```
index.html   — shell + navigation
config.js    — one setting: window.INNOFORGE_API_BASE (backend URL)
app.js       — hash router, fetch layer, and every view (vanilla DOM)
app.css      — the Innodata-inspired theme (navy / azure / copper)
```

No npm, no bundler, no external fonts or scripts: the console renders
entirely from these four files plus the backend's JSON.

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
