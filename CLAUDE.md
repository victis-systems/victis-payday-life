# Payday Life

Payday Life is a free Victis Life app for people paid by the hour or in tips, often with no data plan. They log shifts, breaks, overtime and tips; the app shows the next paycheck and which bills land before it ("will I make rent?"). Android only, built for F-Droid.

The whole app is `index.html` (screens, readable vanilla JavaScript, no build step), `pay.js` (the pay math: pay periods, overtime, paychecks, withholding, bill dates and the money line), `paystub.js` (the paystub check: finds the numbers in the text read off a paystub photo and compares them with what was logged) and `lib/` (the photo reader, Tesseract.js, copied from npm). `android-app/` wraps them with Capacitor 8.

## Rules

- **Android only.** Do not add iOS, desktop, or other platform targets.
- **No Google at all.** No Google libraries, services, fonts, sign-in or ML Kit. The one exception is plain YouTube links (Settings > Learn more), which stay in every Victis app.
- **No analytics, ads SDKs, or tracking libraries.**
- **Everything stays on the phone.** No accounts, cloud sync or remote storage, and no network requests apart from Report a bug. Shifts, tips, bills, paychecks and paystub photos never leave the phone. The Android app's internet permission is only for Report a bug: The internet permission is optional and is only ever used to send a bug report you write. Nothing else in the app goes online, and your data stays on your phone.
- **No AI and no Victis servers.** Life apps never call Claude, the Victis brain or Cloudflare (Derek, 2026-12-07: Life apps "don't touch Claude at all. And don't touch Cloudflare at all"). The one exception is Report a bug, by his later word: "The bug report can reach Cloudflare and go to the servers there, but what I don't want is I don't want them to use our storage. They can use our bug report." The paid AI paystub check, AI blocks and Help teach the Victis AI were removed in 1.3.0. Don't add them back.
- **The paystub check runs on the phone.** The person picks a photo of their paystub; Tesseract.js (in `lib/`) reads the text on the phone; `paystub.js` finds the numbers; the person checks and fixes them in plain boxes (or types them in); then the app compares them with what they logged for that pay period and says what doesn't match. The photo is only held in memory while it's read, and is never saved. It never claims legal certainty: the paystub, the employer or the state's labor office has the final word.
- **Libraries ship inside the app.** `lib/` holds the pinned npm files of `tesseract.js`, `tesseract.js-core` and `@tesseract.js-data/eng` (Apache-2.0 and MIT), copied by `npm run vendor` and checked by `npm run vendor:check`. The page sets Tesseract's `workerPath`, `corePath` and `langPath` to `lib/`, so nothing is fetched from a CDN. To update them, change the pinned versions in `package.json`, run `npm ci && npm run vendor`, and commit `lib/`. Permissive licences only: no GPL, LGPL or AGPL.
- **Simple screens.** The people using this don't trust apps and only use one if it's simple: big buttons, plain words, one thing per screen.
- **Secrets never go in the repo.** That includes signing keystores (`.jks`, `.keystore`), key passwords, `local.properties`, `.env` files and API keys. Check staged files before every commit.
- **Built for F-Droid.** Every Victis app follows the F-Droid standard in `.github/fdroid/F-DROID.md` (master copy in the victis-systems repo). As a Life app it has no `ai-blocks` marker, and its internet permission is only for Report a bug (the check allows it because `victis-report-bug.js` is in the repo). Keep the "F-Droid check" green.
- **Never name the developer's past employer** anywhere a user can see it.

## Existing network calls

Only Report a bug (Derek, 2026-12-07: "put it in all the new apps and all the apps being created"; "add the internet permission and say internet permission is optional for all these apps. It only is ever needed for you to send us a bug report"; "The bug report can reach Cloudflare and go to the servers there, but what I don't want is I don't want them to use our storage. They can use our bug report."). Report a bug sends the person's words, the app version and the Android version to the Victis bug intake (`bugs.victis.systems`), only when they tap Send. A report written with no connection waits on the phone and goes when it's back online. It is the shared kit `victis-report-bug.js` (copied unchanged from `Z:\Workshop\VictisApps\_kits\report-bug\web\`), opened from the Report a bug button in Settings, and it posts only to `https://bugs.victis.systems/report`. The version sent is `APP_VERSION` in index.html, kept the same as `versionName`. Tests fake the intake and never send to the real one.

The paystub reader loads its own files from `lib/` next to `index.html` (inside the app on Android, or from the web version's own site), never from the internet. Do not add another network call without the owner's explicit approval.

## Data

Kept in `localStorage` under `paydaylife.v1`: `settings` (hourly pay, pay schedule, payday and the last day it covers, overtime rules, withholding), `shifts`, `bills` (with the dates marked paid), `checks` (what actually came, and the last paystub check: `stubReply` the plain-words result, `stubAt` when, `stubNumbers` the numbers as the person checked them, `stubProblems` how many didn't match), `moneyNow` and `clock` (a shift in progress). Data saved by older versions may still have an `ai` field: it's ignored on load and dropped on the next save. Backups are a plain JSON file; the shifts export is a CSV file.

## Tests

`npm ci && npm test` runs the pay math tests (`tests/pay.test.cjs`), the paystub reading and comparing tests (`tests/paystub.test.cjs`), one real photo-reading test with Tesseract.js in Node (`tests/ocr.test.cjs`, on `tests/fixtures/paystub.png`, drawn by `tests/fixtures/make-paystub.py`) and a walk-through of the real `index.html` in jsdom with the reader stubbed (`tests/ui.test.cjs`). `npm run vendor:check` makes sure `lib/` matches the pinned npm packages. The Android check also walks through the app inside the emulator's WebView, offline and with no sound, including reading a drawn paystub with the real reader (`.github/scripts/webview-flow.mjs`).
