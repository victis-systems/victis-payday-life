# Payday Life

Payday Life is a free Victis Life app for people paid by the hour or in tips, often with no data plan. They log shifts, breaks, overtime and tips; the app shows the next paycheck and which bills land before it ("will I make rent?"). Android only, built for F-Droid.

The whole app is `index.html` (screens, readable vanilla JavaScript, no build step) and `pay.js` (the pay math: pay periods, overtime, paychecks, withholding, bill dates and the money line). `android-app/` wraps them with Capacitor 8.

## Rules

- **Android only.** Do not add iOS, desktop, or other platform targets.
- **No Google at all.** No Google libraries, services, fonts, sign-in or ML Kit. The one exception is plain YouTube links (Settings > Learn more), which stay in every Victis app.
- **No analytics, ads SDKs, or tracking libraries.**
- **Everything stays on the phone, apart from the one paid AI feature.** No accounts, cloud sync or remote storage. Shifts, tips, bills and paychecks never leave the phone.
- **One paid AI feature: the paystub check.** Bought with AI blocks, run by the private Victis brain (`https://systems-api.victis.systems/api`, feature `payday.paystub`, which uses the Anthropic API). It sends only the paystub photo the person picks and what they logged for that one pay period, only when they press "Check it". The app must stay fully useful without it. AI is paid with blocks only, unless the person turns on **Help teach the Victis AI** in Settings (off by default, kept only on the phone as localStorage `victis.teachBrain` = "1"). Only then does the request carry `teach: true`: the server keeps what was sent (never the photo) and the reply for up to 365 days under an anonymous hash of the AI key, and the first such request gives a one-time 3¢ free start (300,000 credits, never refilled). Never send `teach` for any other reason. The brain's code and keys never go in this repo.
- **Simple screens.** The people using this don't trust apps and only use one if it's simple: big buttons, plain words, one thing per screen.
- **Secrets never go in the repo.** That includes signing keystores (`.jks`, `.keystore`), key passwords, `local.properties`, `.env` files, AI keys and API keys. Check staged files before every commit.
- **Built for F-Droid.** Every Victis app follows the F-Droid standard in `.github/fdroid/F-DROID.md` (master copy in the victis-systems repo). The marker `.github/fdroid/ai-blocks` tells the check this Life app has one AI block feature, so its internet permission is a note, not a failure, and the F-Droid description must carry the online disclosure. Keep the "F-Droid check" green.
- **Never name the developer's past employer** anywhere a user can see it.

## Existing network calls

Only the AI block calls in `index.html`, all to `https://systems-api.victis.systems/api`: `POST /key` (makes an anonymous AI key), `POST /wallet/redeem` (adds a block code), `GET /wallet` (balance), `DELETE /key` (removes the key), `POST /ai/payday.paystub` (the paystub check) and `DELETE /ai/teach` (deletes what this key taught, when Help teach the Victis AI is turned off or the key is removed; if offline it sets `victis.teachForgetPending` and retries on the next AI call or app start). Each runs only when the person presses its button.

Report a bug (Derek, 2026-12-07: "put it in all the new apps and all the apps being created"): Report a bug sends the person's words, the app version and the Android version to the Victis bug intake (`bugs.victis.systems`), only when they tap Send. A report written with no connection waits on the phone and goes when it's back online. It is the shared kit `victis-report-bug.js` (copied unchanged from `Z:\Workshop\VictisApps\_kits\report-bug\web\`), opened from the Report a bug button in Settings, and it posts only to `https://bugs.victis.systems/report`. The version sent is `APP_VERSION` in index.html, kept the same as `versionName`. Tests fake the intake and never send to the real one.

Do not add another network call without the owner's explicit approval.

## Data

Kept in `localStorage` under `paydaylife.v1`: `settings` (hourly pay, pay schedule, payday and the last day it covers, overtime rules, withholding), `shifts`, `bills` (with the dates marked paid), `checks` (what actually came, and the last paystub reading), `moneyNow`, `clock` (a shift in progress) and `ai` (the AI key and balance). Backups are a plain JSON file; the shifts export is a CSV file.

## Tests

`npm ci && npm test` runs the pay math tests (`tests/pay.test.cjs`) and a walk-through of the real `index.html` in jsdom (`tests/ui.test.cjs`). The Android check also walks through the app inside the emulator's WebView, offline and with no sound (`.github/scripts/webview-flow.mjs`).
