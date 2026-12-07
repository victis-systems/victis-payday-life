# Payday Life privacy

Payday Life is made by Victis. In short: everything stays on your phone. The internet permission is optional and is only ever used to send a bug report you write. Nothing else in the app goes online, and your data stays on your phone.

- **No account, no ads, no tracking.** There's no sign-up, no analytics, no ad library and no crash reporter. The app uses no Google services.
- **Your shifts, tips, bills and paychecks stay on your phone.** They're kept in the app's own storage and never sent anywhere. There's no cloud sync. Google cloud backup is turned off for the app.
- **Backups are files you save yourself.** "Save a backup" makes a file on your phone. Where it goes from there is up to you.
- **The paystub check.** When you pick a paystub photo, the app reads it on your phone with a text reader that ships inside the app (PaddleOCR's models, run by ONNX Runtime). Nothing from Google is used. The photo is never sent anywhere and isn't kept: once the numbers are read, it's thrown away. Only the numbers you check and the result are saved with that paycheck, on your phone. You can also skip the photo and type the numbers in yourself. The check only compares numbers. It isn't legal advice, and your paystub, your employer or your state's labor office has the final word.
- **Report a bug.** Report a bug (in Settings) sends your words, the app version and the Android version to the Victis bug intake (bugs.victis.systems), only when you tap Send. A report written with no connection waits on your phone and goes when it's back online. The screen shows exactly what will be sent first. No name, email, location or anything that identifies you or your phone is sent, and the intake keeps no record of who sent it.
- **Reminders and the widget.** If you turn reminders on, the app works out when they're due on your phone and your phone's own alarm shows them. Nothing about them goes online. Reminders and the widget hide amounts when you've chosen to hide amounts, and the lock screen shows only "Payday Life · Reminder".
- **Links.** The YouTube links in Settings open in your phone's browser, outside the app.
- **Deleting everything.** Settings > Delete everything removes all your shifts, bills and paychecks from the phone. Uninstalling the app does the same.
