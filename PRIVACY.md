# Payday Life privacy

Payday Life is made by Victis. In short: what you log stays on your phone, and the only thing that ever goes online is the optional, paid AI paystub check, when you press its button.

- **No account, no ads, no tracking.** There's no sign-up, no analytics, no ad library and no crash reporter. The app uses no Google services.
- **Your shifts, tips, bills and paychecks stay on your phone.** They're kept in the app's own storage and never sent anywhere. There's no cloud sync. Google cloud backup is turned off for the app.
- **Backups are files you save yourself.** "Save a backup" makes a file on your phone. Where it goes from there is up to you.
- **The AI paystub check (paid, optional).** Only when you pick a paystub photo and press "Check it", the app sends that photo (shrunk on your phone first) and what you logged for that one pay period (the dates, hours and overtime for each shift, your hourly pay and overtime rule, extra pay, card tips, the total before taxes and, if you typed it in, the take-home amount) to the Victis AI server, which uses the Anthropic API to read it. The answer comes back and is saved with that paycheck on your phone. Victis doesn't keep the photo or your numbers; the server keeps only an anonymous key id, the feature name and the time, to count your AI blocks. The app reminds you to crop out your Social Security number and bank account number before you send.
- **Why the AI check is online.** The AI behind it took 1.5 years to develop, and keeping it on the server stops it being copied.
- **AI blocks.** Your AI key is a random code kept on your phone. It isn't linked to your name, email or phone number. Removing it in Settings deletes it from the server too.
- **Reminders and the widget.** If you turn reminders on, the app works out when they're due on your phone and your phone's own alarm shows them. Nothing about them goes online. Reminders and the widget hide amounts when you've chosen to hide amounts, and the lock screen shows only "Payday Life · Reminder".
- **Links.** The YouTube links in Settings open in your phone's browser, outside the app.
- **Deleting everything.** Settings > Delete everything removes all your shifts, bills and paychecks from the phone. Uninstalling the app does the same.
