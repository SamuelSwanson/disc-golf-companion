# Disc Golf Companion

A free, browser-based training companion for disc golf throwing form.

You film one throw on your phone, open the video in the app, and the app tracks your body frame by frame. It then shows what a 2D video can honestly measure (with a confidence label on every number) and suggests drills to work on. **Everything runs in your web browser on your own device. Videos are never uploaded.** There is no server, no account and no cost to run it.

The design decisions and long-term plan are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The guided session is in [docs/GUIDED-SESSION.md](docs/GUIDED-SESSION.md), and net accuracy, the net game and the whip score are in [docs/NET-ACCURACY.md](docs/NET-ACCURACY.md).

---

## Contents

1. [What you need](#1-what-you-need)
2. [Running the app on your computer (VS Code, step by step)](#2-running-the-app-on-your-computer-vs-code-step-by-step)
3. [Other commands](#3-other-commands)
4. [Where the pose model files come from](#4-where-the-pose-model-files-come-from)
5. [Troubleshooting](#5-troubleshooting)
6. [Project structure](#6-project-structure)
7. [Status: what works today](#7-status-what-works-today-2026-10-11)
8. [More documentation](#8-more-documentation)
9. [Putting it online with Cloudflare Pages](#9-putting-it-online-with-cloudflare-pages-free)

---

## 1. What you need

| Tool | Why | How to check |
|---|---|---|
| **Node.js 22.x** | Runs the development tools (it includes `npm`, the package installer). | Open a terminal and type `node --version`. You should see `v22.something`. |
| **VS Code** | The code editor used in the steps below. | — |
| **Git** (optional) | Saves versions of the code. | `git --version` |
| A modern browser | **Chrome or Edge** recommended for development. Firefox and Safari also work. | — |

> **About the Node version.** This computer currently has **Node 22.3**. The newest Vite (the tool that serves and builds the app) needs Node 22.12 or newer, so the project is deliberately pinned to **Vite 6**, which works on 22.3.
> If you update Node to the current LTS ("long-term support") version, we can move to the latest Vite. To update on Windows, run this in a terminal, then close and reopen VS Code:
>
> ```
> winget install OpenJS.NodeJS.LTS
> ```

---

## 2. Running the app on your computer (VS Code, step by step)

You only need steps 1–3 the first time. After that, just do steps 1, 2 and 4.

1. **Open the project folder.** In VS Code: **File → Open Folder…** and choose
   `C:\Users\samue\source\disc-golf-companion`.
2. **Open a terminal inside VS Code.** Press **Ctrl + `** (the backtick key, usually left of the `1` key), or use **Terminal → New Terminal**. A panel opens at the bottom. It is already "in" the project folder.
3. **Install the packages** (first time, and whenever `package.json` changes). Type:
   ```
   npm install
   ```
   This downloads the libraries into a folder called `node_modules` and copies the pose-tracking engine into `public/mediapipe-wasm` (see [section 4](#4-where-the-pose-model-files-come-from)). It takes a minute or two. Warnings in yellow are normal; red `ERR!` lines are not (see [Troubleshooting](#5-troubleshooting)).
4. **Start the app.** Type:
   ```
   npm run dev
   ```
   After a few seconds you'll see something like:
   ```
     VITE v6.x  ready in 500 ms
     ➜  Local:   http://localhost:5173/
   ```
5. **Open the app.** Hold **Ctrl** and click the `http://localhost:5173/` link in the terminal, or type it into your browser.
   While `npm run dev` is running, any change you save in the code appears in the browser automatically.
6. **Stop the app** when you're done: click in the terminal and press **Ctrl + C** (answer `Y` if asked).

> "localhost" means "this computer". Nothing is published to the internet by these steps.

---

## 3. Other commands

Run these in the VS Code terminal from the project folder.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the development server at http://localhost:5173 (see above). |
| `npm test` | Runs all automated tests once and prints a pass/fail summary. |
| `npm run test:watch` | Re-runs tests automatically whenever you save a file. Press `q` to quit. |
| `npm run build` | Checks all TypeScript types, then creates the finished website in the `dist/` folder. This is what would be uploaded to a host. |
| `npm run preview` | Serves the `dist/` folder locally (usually at http://localhost:4173) so you can test the built version. Run `npm run build` first. |
| `npm run typecheck` | Only checks TypeScript types (faster than a full build). |
| `npm run lint` | Checks the code for common mistakes and rule violations. |

---

## 4. Where the pose model files come from

Pose tracking uses Google's **MediaPipe Pose Landmarker**, which needs two kinds of files. Both are served by this app itself, so the default setup never contacts a third-party server.

| Files | Where they live | Where they come from |
|---|---|---|
| **The "full" pose model** (`pose_landmarker_full.task`, about 9 MB) | `public/models/` | **Committed to the repository.** Nothing to do. |
| **The tracking engine** (WebAssembly `.wasm` + `.js` files) | `public/mediapipe-wasm/` | **Copied automatically by `npm install`** from the `@mediapipe/tasks-vision` package, by `scripts/copy-mediapipe-wasm.mjs`. This folder is not committed (it's in `.gitignore`). If it is missing, run `npm install` again. |
| **The "heavy" model** (optional, about 29 MB) | Not stored here | Too big to host for free (over the 25 MB per-file limit), so it downloads **directly from Google's model server** — only if you choose it in **Settings → Pose model** and tick the consent box. Your video still never leaves the device. |

---

## 5. Troubleshooting

**`'npm' is not recognized as an internal or external command`** (or `node` not recognized)
Node.js is not installed, or VS Code was opened before it was installed. Install Node (see [section 1](#1-what-you-need)), then **close every VS Code window and reopen it** so the terminal picks up the change. Still failing? Restart Windows.

**`Port 5173 is in use`**, or the app opens on a different port
Another copy of the dev server is probably still running (perhaps in another terminal tab). Either use the new address Vite prints (for example `http://localhost:5174/`), or find the old terminal and press **Ctrl + C**. In VS Code you can close old terminals with the bin icon in the terminal panel.

**My iPhone video (`.mov`) won't play or shows a black picture**
iPhones record in **HEVC (H.265)** by default, which Chrome and Edge on Windows often can't decode. Options:
- For future clips: on the iPhone, **Settings → Camera → Formats → Most Compatible**. This records H.264, which plays everywhere.
- For an existing clip copied by USB cable: on the iPhone, **Settings → Photos → Transfer to Mac or PC → Automatic** makes the iPhone convert videos to a compatible format while copying.
- Or convert it with a free tool such as HandBrake (choose an "H.264" preset; keep the original frame rate).
- Or open the app in Safari on a Mac, which can play HEVC.
See [docs/RECORDING-GUIDE.md](docs/RECORDING-GUIDE.md) for recommended camera settings.

**Pose tracking fails / "could not load the model"**
Check that `public/mediapipe-wasm/` exists and contains `.wasm` files. If not, run `npm install`.

**`npm install` shows red `ERR!` lines**
Read the first error line. Common causes: no internet connection, or an old Node version (`node --version` should start with `v22`). Delete the `node_modules` folder and try `npm install` again.

**My saved analyses disappeared**
The app stores data in the browser (see the **Settings → Where your data lives** page). Clearing browsing data, using a private window, a different browser, or (on Safari) not visiting for 7 days can remove it. Import your latest backup file from **Settings → Import a backup**.

**Tests fail after I changed something**
Run `npm test` and read the first failure: it shows the file, the line and what was expected versus received.

---

## 6. Project structure

```
disc-golf-companion/
├─ docs/                 Documentation (architecture, development guide, filming guide)
├─ public/               Files served as-is: pose model, tracking engine, icon
├─ scripts/              Small helper scripts (copying the tracking engine on install)
├─ src/
│  ├─ app/               App shell: navigation, routes, error pages
│  ├─ ui/                Shared design system: colours/sizes (tokens.css), Button, Card, Badge, Notice…
│  ├─ features/          One folder per screen
│  │  ├─ dashboard/      Home page
│  │  ├─ video-analysis/ Upload, player, pose overlay, event marking, results, compare
│  │  ├─ drills/         Drill library and drill details
│  │  ├─ resources/      Directory of instructional resources
│  │  └─ settings/       Preferences, backup export/import, delete all data
│  ├─ core/              Pure calculation logic (no React, no browser UI) — fully unit-tested
│  ├─ video/             Browser video helpers: metadata, frame stepping, running the pose model
│  ├─ workers/           Background thread that runs pose tracking without freezing the page
│  ├─ data/              Local database (IndexedDB via Dexie), backups, storage helpers
│  └─ content/           Drills, resources, creators and coaching rules, stored as data files
├─ index.html            The single HTML page the app runs in
├─ package.json          Dependencies and the npm commands listed above
└─ vite.config.ts        Dev server / build / test configuration
```

Tests live next to the code they test, named `*.test.ts` or `*.test.tsx`.

---

## 7. Status: what works today (2026-10-11)

This is an early **MVP** (minimum viable product). Measurements are 2D estimates from a single camera and have not been scientifically validated. Treat them as a guide, not a lab result.

| Area | Status |
|---|---|
| App shell: blue–violet look, five main pages in a bottom tab bar on phones (sidebar on bigger screens), the rest under **More**; light / dark theme with a System / Light / Dark switch (Settings → Appearance, or the round button at the top) | Built |
| Dashboard (workflow overview, recent analyses, backup reminder) | Built |
| Settings: default hand/style/units, pose model choice with consent for the heavy model | Built |
| Local data: storage on this device, backup export, backup import with preview and conflict handling, delete all data, persistent-storage request, storage usage | Built |
| Video analysis: upload, on-device pose tracking, skeleton overlay, frame stepping, manual + automatic (plant-foot) events, 2D measurements and timing with quality labels, save/reopen | MVP built — **not yet tested on real throw videos** |
| Side-by-side comparison of two analyses (aligned on an event) | MVP built |
| Drill library (16 original drills) and resource directory (5 creators, verification status shown) | MVP built |
| Coaching observations / "pick a priority" | Early version |
| Follow-up tracking (baseline → drill → follow-up → before/after) | Not built yet |
| TechDisc data: Throws page with CSV import (TechDisc export recognised, any other CSV by matching columns), skips throws already imported, summary and list | Early version (2026-10-30) — **built against a sample file, not a real TechDisc export yet**; manual entry not built |
| Flight simulator, courses, accounts, sync | Not built yet (see the plan in ARCHITECTURE.md §5) |

**Your data:** analyses and settings are stored in this browser only. **Video files are not stored** — only the analysis results and a small preview picture. Back up regularly from **Settings → Export a backup**.

---

## 8. More documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — decisions, what can and can't be measured from video, the phase plan.
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) — for whoever changes the code: module rules, data contracts, database migrations, adding drills/rules, testing.
- [docs/RECORDING-GUIDE.md](docs/RECORDING-GUIDE.md) — how to film a throw so the analysis works well.

---

## 9. Putting it online with Cloudflare Pages (free)

The repository is private, and GitHub Pages can't serve a private repo on the free plan, so the site is hosted on **Cloudflare Pages** (free; allows ads later; see docs/ARCHITECTURE.md §8). Cloudflare builds the repo itself on every push. No keys or secrets are stored in this repo.

Things to know:
- The site address will be `https://<project-name>.pages.dev` (a custom domain can be added later).
- Every push to `main` updates the live site. **Every other branch gets its own preview link**, e.g. `https://guided-session.<project-name>.pages.dev`, which is handy for sending testers a version before it's merged.
- It's https, which the camera and microphone need.
- GitHub still checks every push (tests, lint, build): `.github/workflows/ci.yml`.

One-time setup (about 5 minutes, in the Cloudflare dashboard):
1. Log in at dash.cloudflare.com → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**.
2. Allow Cloudflare's GitHub app to see this repository (only this one is enough), then pick it.
3. Build settings:
   - Framework preset: **None**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variable: `NODE_VERSION` = `22`
4. **Save and Deploy.** The first build takes 2–3 minutes; the address appears when it's done.

`public/_redirects` makes deep links and page refreshes work (the app handles its own routes), and `public/_headers` limits camera and microphone use to this site.
