# Building Payday Life for Android

The Android app lives in `android-app/`. It wraps the web app (`index.html` and `pay.js` in the repo root) with [Capacitor](https://capacitorjs.com) 8. The web app itself is not changed: each build copies it into the Android project.

| | |
| --- | --- |
| App ID (package name) | `systems.victis.paydaylife` (permanent once the app is published) |
| Target and compile SDK | Android 16 (API 36) |
| Minimum Android version | 7.0 (API 24) |
| Permissions | Internet (only the paid AI paystub check, and Report a bug when the person taps Send), notifications (only the reminders the person turns on; Android asks first), start at boot (only to set those reminders again after a restart). No exact alarms, wake locks or background service. |

## What you need

- Node.js 22 or newer
- JDK 21
- Android Studio, or the Android SDK command-line tools with API 36 installed

## Build a debug APK

```
cd android-app
npm ci
npm run sync
cd android
./gradlew assembleDebug
```

On Windows, type `gradlew.bat` instead of `./gradlew` (here and below).

The APK is at `android-app/android/app/build/outputs/apk/debug/app-debug.apk`. Install it with `adb install -r app-debug.apk`, or open `android-app/android` in Android Studio and press Run.

Run `npm run sync` again whenever `index.html` or `pay.js` changes, so the app gets the new version.

GitHub also checks every pull request (the "Android debug build" check). It builds a debug APK and an unsigned release bundle, checks the app asks only for the permissions in `android-app/allowed-permissions.txt` (internet, allowed only because of the `.github/fdroid/ai-blocks` marker, notifications and start at boot for reminders), then opens the APK on a silent emulator. With the emulator's Wi-Fi and data switched off, it walks through setup, clocking in and out, a shift with tips, a bill, the verdict on the Payday screen and a paycheck inside the real WebView, and checks that Back closes a screen first and then sends the app to the background. Then it turns reminders on, checks a reminder is posted by the app's own alarm, that the home-screen widget is offered and has its data, and that the widget's Clock in button clocks in. Screenshots and the log are attached to that run under Artifacts.

## Tests

```
npm ci
npm test
```

Runs the pay math tests and a walk-through of the real `index.html` in jsdom. No browser, no network.

## Icons

`node scripts/make-icons.mjs` draws the icon (a calendar page with a gold coin on deep teal) with no image libraries and writes the web icons, the F-Droid icon and feature graphic, and the Android launcher PNGs. The Android vector icon in `android-app/android/app/src/main/res/drawable/` draws the same shapes.

## F-Droid listing

F-Droid reads the app's listing from `fastlane/metadata/android/en-US/`: `title.txt`, `short_description.txt`, `full_description.txt`, `changelogs/<versionCode>.txt` and `images/`. The description carries the online disclosure for the AI paystub check (what goes to the server, what comes back, the Anthropic API, and why it's online), because F-Droid lists the app as using a Non-Free Network Service (`AntiFeatures: NonFreeNet` in the recipe). Each new release needs a `changelogs/<versionCode>.txt` and a git tag such as `v1.0.1`, because F-Droid builds from the tag. F-Droid takes an app only once its source has been public for 3 months. Nothing in `fastlane/` ships in the app.

The "What makes it different" paragraph is dated. Search F-Droid again on the day of filing and change it if another app now does the same thing.

## Build a signed release

The release signing setup is the same as the other Victis Life apps: `app/build.gradle` reads `android-app/android/keystore.properties` (or the file named by `VICTIS_KEYSTORE_PROPERTIES`), which is never committed. Make and keep the key only on the owner's own PC.

```
cd android-app/android
./gradlew assembleRelease
```

## How the Android app differs from the website

- **Internet only for the paystub check and Report a bug.** The page loads nothing from outside: backups are a JSON file and the shifts export is a CSV file, both made on the phone. If `index.html` ever loads a library from cdnjs, `npm run sync` stops and says so.
- **Saving files.** Backups and exports open Android's "Save to" screen. Importing a backup and picking a paystub photo use Android's file picker.
- **Links** (the YouTube videos) open in the phone's browser.
- **Data** is kept in the app's private storage on the phone. Google cloud backup is turned off for the app.
- **Back button.** It first asks the page's own `window.paydayLifeBack()` to close the top screen. If nothing is open, it sends the app to the background.

## Don't change these later

- The app ID.
- `server.hostname` (`localhost`) and `server.androidScheme` (`https`) in `android-app/capacitor.config.json`. The app's saved data belongs to that address, so changing either one makes existing data look gone.

## Files

- `index.html`: the app's screens. `pay.js`: the pay math, also used by the tests.
- `android-app/capacitor.config.json`: app ID, name and Capacitor settings.
- `android-app/scripts/copy-web.mjs`: copies the web app into `android-app/www/` and adds `web-extra/victis-android.js`.
- `android-app/web-extra/victis-android.js`: the small Android-only script described above.
- `.github/workflows/android-debug.yml`, `.github/scripts/smoke-test.sh` and `.github/scripts/webview-flow.mjs`: the debug build and emulator check.
- `.github/workflows/tests.yml`: the tests. `.github/workflows/fdroid-check.yml`: the F-Droid check.
