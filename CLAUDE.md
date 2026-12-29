# Shyft On: onboarding for Claude Code

Read this first. It is the hand-over from the laptop where the project was built. Chat history and Claude's saved notes do NOT travel between machines, so everything you need is here and in the code.

## What this is
Shyft On (ShyftOn Technologies) books trained "fixers" for restaurants, hotels, retail and warehouses in India: cleaning, front-of-house help and operations tasks. Owner: Arun. Live at https://shyfton.in.

| Path | What it is |
|---|---|
| `index.html` | Marketing website (home page) |
| `app/index.html` | The booking web app at /app. One big file: services, pricing engine, UI. |
| `app/prices.js` | GENERATED from the CSV. Do not hand-edit. |
| `app/manifest.webmanifest`, `app/sw.js` | PWA manifest and service worker (needed for the Android app) |
| `data/instaff_prices_v1.csv` | Source of truth for built-in prices |
| `admin/index.html` | Admin panel. Prices tab, service content and photos are saved to Supabase `site_content`, which overrides the built-in values in the live app. |
| `fixer/`, `terms/`, `privacy/` | Fixer page, Terms, Privacy policy (privacy is a draft needing legal review) |
| `api/` | Vercel serverless: `leads.js`, `config.js` |
| `tools/build-prices.mjs` | CSV to `app/prices.js` |
| `tests/price-cases.cjs` | The test suite (jsdom) |
| `assets/icons/` | Placeholder app icons (blue diamond on grey). Replace when the real logo arrives. |
| `Website/`, `design/` | Early design explorations, not deployed logic |

## Commands
- `npm install` once, then `npm test`. It must print "All checks passed" before every commit.
- `npm run build:prices` after editing the CSV (Vercel also runs it on deploy). Commit the regenerated `app/prices.js`.
- Preview locally: `python3 -m http.server 8767` in the repo root, open http://localhost:8767/app/. Hard-refresh. The service worker caches `/assets`.

## Deploy workflow
`main` auto-deploys to Vercel (shyfton.in). Work on a feature branch, run `npm test`, commit, then `git checkout main && git merge --ff-only <branch> && git push`. Check live with `curl -s "https://shyfton.in/app/?x=$RANDOM" | grep -c <marker>` (deploys take about a minute). Commit messages end with a `Co-Authored-By: Claude ...` trailer.

## Rules from Arun (follow them)
- `SERVICE_AVAILABLE = false` in `app/index.html` is intentional: the app is not live for real customers yet. Do not flip it or ask about it.
- Never commit secrets. `.env*` is gitignored (`.env.local` holds a Vercel token and a Google Maps key; Arun can supply them if needed). Never send user or project details to external services.
- Wording to customers: use "you/your", never "customer". The user decides content and copy. Show the proposed wording first when a change is big or ambiguous.
- A price that is pending: leave the CSV cell blank. The app then shows "Price confirmed on call".
- Launch offer: 25% off every booking, no minimum order. There is no "Add to cart".
- Tests: this site is static; verify UI changes with jsdom or a headless Chrome screenshot (mobile width 412px), not just by reading code.
- Only stop processes you started.

## How the app works (`app/index.html`)
- `SERVICES` array: each service has `id`, `name`, `cat` (Cleaning / Front of house / Operations), `steps`, `init`, `calc`, `rows`, `valid`, `content` (included / not included / please have ready), optional `disclaimer`, `showApprox`, `hideTime`.
- `PRICERS` + `priceFor/quoteFor` compute prices from `prices.js` plus admin overrides (`applyPriceOverrides()`).
- `staffing(workload, {limit, one})` decides the number of fixers and time. Most services cap at 240 minutes; Restaurant Ready and Kitchen Cleaning have no cap (1 fixer).
- Home is a tile grid grouped by category (`?ui=classic` shows the old list). Each tile: photo, name, tagline (`blurbOf`), "Starting from" price (`tilePrice`, with `TILE_START` for the cheapest option).
- Adding a service means touching: app `SERVICES`/`PRICERS`/`FACILITIES`/`SVC_BLURB`/`DEMAND_ORDER`/`SVC_PHRASE`, the CSV, website `index.html` (S map, HOTEL, ORD), admin `SERVICES`/`BLURB`/`PHRASE`, and `tests/price-cases.cjs` ("same N services" check). Kitchen Prep (`kitchen_prep`) is the latest example.
- App-style behaviour already built: slide transitions, Android back button (history guard), haptics, 44px tap targets.

## THE CURRENT TASK: Android app
Goal: publish the web app on Google Play as an Android app.
Plan: PWA wrapped as a Trusted Web Activity with Bubblewrap.
- Done and live: web manifest (`start/scope /app/`, standalone, icons), service worker (offline screen, network-first for pages and prices), icons, `/privacy/` page.
- TO DO on this laptop:
  1. Install JDK 17 and the Android SDK (Android Studio or command-line tools). Large downloads, so this is why the work moved.
  2. `npx @bubblewrap/cli init --manifest=https://shyfton.in/app/manifest.webmanifest`, then `bubblewrap build` to produce a test APK/AAB. Package name to agree with Arun (for example `in.shyfton.app`).
  3. Create the signing key (Arun must keep and back up the keystore and its passwords; never commit them). Add `/.well-known/assetlinks.json` to the site with the key's SHA-256 fingerprint so the browser bar disappears, and add the matching `vercel.json` header if needed.
  4. Play Console listing: screenshots, feature graphic, short and full description, content rating, data-safety form, privacy URL https://shyfton.in/privacy/.
- Open questions for Arun:
  - Is ShyftOn Technologies a registered company? A personal Play account needs 12 testers for 14 days before production. An organisation account needs a D-U-N-S number.
  - The real logo (SVG or large PNG) to replace the placeholder icons.
  - The privacy policy draft needs his or legal review.
  - Whether to also offer an iPhone version later (a PWA already works via Add to Home Screen).

## Other open items
- Toilet Cleaning: Arun must clear the old saved Minimum price (Rs 260) in admin (Prices, Toilet Cleaning, Minimum price, Save prices).
- Unanswered: remove or hide Store Cleaning in admin; whether to drop the mirrors/countertops counters in Toilet Cleaning; page subtitle lines for Garbage and Loading; which taglines to use for Waiter Service, Table Cleaning, Packing & Tagging.
- Ideas offered: "Book again", animated confirmation with add-to-calendar, loading skeletons, dark mode, search or a "Most booked" row on the grid.
- Photos still missing for Kitchen Prep, Equipment Cleaning, Equipment Deep Cleaning (uploaded via admin).
