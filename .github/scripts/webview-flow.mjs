// Drives Payday Life inside the emulator's real WebView over the Chrome DevTools socket.
//   node webview-flow.mjs <port> <out folder> [open-bill | expect-bills-tab | reminders | restore-sync | expect-clocked-in]
// The smoke test forwards the app's DevTools socket to <port> first (debug builds only).
// With no step named, it clears the app's storage and walks through setup, clocking in and out,
// a shift with tips, the money you have, a bill, the home verdict and one paycheck, checking the
// words on screen at each step. It saves a screenshot of each screen in <out folder>.
// Needs Node 22 (built-in fetch and WebSocket). Sends nothing anywhere but the local socket.
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const [port, out = "smoke", step = "flow"] = process.argv.slice(2);

async function connect() {
  let pages = [];
  for (let i = 0; i < 20 && !pages.length; i++) {
    try {
      pages = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((p) => p.type === "page" && p.webSocketDebuggerUrl);
    } catch (e) { /* the socket isn't up yet */ }
    if (!pages.length) await new Promise((r) => setTimeout(r, 1000));
  }
  if (!pages.length) throw new Error("no page in the WebView's DevTools list");
  const ws = new WebSocket(pages[0].webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error("couldn't open the DevTools socket")); });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise((res) => { const n = ++id; waiting.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  return { ws, send };
}

const { ws, send } = await connect();
async function js(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.result && r.result.exceptionDetails) throw new Error("page error: " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text));
  return r.result && r.result.result ? r.result.result.value : undefined;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const text = () => js(`document.getElementById("app").innerText.replace(/\\s+/g, " ")`);
async function expectText(label, ...words) {
  let t = "";
  for (let i = 0; i < 20; i++) {
    t = await text();
    if (words.every((w) => t.includes(w))) { console.log(`ok   ${label}`); return; }
    await sleep(250);
  }
  console.log(`FAIL ${label}: expected ${JSON.stringify(words)}\n     screen: ${t.slice(0, 600)}`);
  throw new Error(label);
}
async function shot(name) {
  try {
    const r = await send("Page.captureScreenshot", { format: "png" });
    if (r.result && r.result.data) writeFileSync(join(out, name + ".png"), Buffer.from(r.result.data, "base64"));
  } catch (e) { /* a screenshot is only for people to look at */ }
}
const click = (sel) => js(`(function(){var el=document.querySelector(${JSON.stringify(sel)}); if(!el) throw new Error("missing ${sel.replace(/"/g, "'")}"); el.click(); return true;})()`);
const set = (id, v) => js(`(function(){var el=document.getElementById(${JSON.stringify(id)}); if(!el) throw new Error("missing #${id}"); el.value=${JSON.stringify(v)}; el.dispatchEvent(new Event("change",{bubbles:true})); return true;})()`);
const daysFromToday = (n) => js(`PayMath.addDays(PayMath.today(), ${n})`);

try {
  if (step === "open-bill") {
    await click('[data-tab="bills"]');
    await click('[data-act="add-bill"]');
    await expectText("bill form open", "Add a bill", "What is it?");
  } else if (step === "expect-bills-tab") {
    await expectText("Back went to the Bills tab", "Bills", "Rent");
    const formGone = await js(`!document.getElementById("f-bname")`);
    if (!formGone) throw new Error("the bill form is still open after Back");
  } else if (step === "reminders") {
    // Turn reminders on in Settings (the smoke test granted notifications first), then hand the
    // app's Android code one test reminder a few seconds away, so the smoke test can see it posted.
    await click('[data-tab="settings"]');
    await js(`(function(){var el=document.getElementById("f-remind"); if(!el) throw new Error("no Remind me switch: the reminders card only shows in the app"); el.checked=true; el.dispatchEvent(new Event("change",{bubbles:true})); return true;})()`);
    await expectText("reminders on", "On payday", "The day before a bill is due", "Home-screen widget");
    await shot("05-reminders");
    const on = await js(`JSON.parse(localStorage.getItem("paydaylife.v1")).remind.on`);
    if (on !== true) throw new Error("reminders didn't turn on");
    await sleep(1000);
    await js(`Capacitor.nativePromise("VictisPayday", "update", { widget: PaydayLife.phoneSummary().widget, reminders: [{ id: "ci-test", at: Date.now() + 4000, title: "Payday Life test reminder", text: "From the emulator check", action: "bills" }] }).then(function(){ return true; })`);
    console.log("ok   reminders on, test reminder handed to the phone");
  } else if (step === "restore-sync") {
    await js(`PaydayLife.sync(); true`);
    await sleep(1500);
    const n = await js(`PaydayLife.phoneSummary().reminders.length`);
    if (!(n > 0)) throw new Error("no real reminders to set");
    console.log(`ok   ${n} real reminders handed back to the phone`);
  } else if (step === "expect-clocked-in") {
    await expectText("clocked in from the widget's button", "On the clock since");
    const clock = await js(`JSON.parse(localStorage.getItem("paydaylife.v1")).clock`);
    if (!clock) throw new Error("the widget's Clock in didn't clock in");
    await shot("06-widget-clock-in");
  } else {
    await js(`localStorage.clear(); location.reload(); true`);
    await sleep(2500);
    await expectText("first screen", "Set up my pay", "Free. No account. Works with no internet.");
    await shot("01-welcome");

    await click('[data-act="setup"]');
    await set("f-rate", "18");
    await set("f-sched", "biweekly");
    await set("f-payday", await daysFromToday(6));
    await set("f-covers", await daysFromToday(1));
    await click('[data-act="save-setup"]');
    await expectText("setup saved", "Next payday", "Clock in");

    await click('[data-act="clock-in"]');
    await expectText("clocked in", "On the clock since", "Clock out");
    await click('[data-act="break-start"]');
    await expectText("on break", "On break", "End break");
    await click('[data-act="break-end"]');
    await click('[data-act="clock-out"]');
    await expectText("clock-out form", "Clocked out", "Cash tips");
    await set("f-start", "09:00");
    await set("f-end", "17:30");
    await set("f-break", "30");
    await set("f-cash", "40");
    await set("f-card", "25");
    await click('[data-act="save-shift"]');
    // 8 hours at $18 = $144, plus $25 card tips = $169 before taxes; 15% out leaves $143.65.
    await expectText("paycheck from the shift", "$143.65", "8 hours", "$40 cash tips");

    await set("f-have", "500");
    await click('[data-act="save-have"]');
    await expectText("money saved", "Money you have now: $500");

    await click('[data-tab="bills"]');
    await click('[data-act="add-bill"]');
    await set("f-bname", "Rent");
    await set("f-bamt", "900");
    await set("f-brep", "monthly");
    await set("f-bday", String(await js(`PayMath.parse(PayMath.addDays(PayMath.today(), 3)).getDate()`)));
    await click('[data-act="save-bill"]');
    await expectText("bill saved", "Rent · $900", "Mark paid");
    await shot("02-bills");

    await click('[data-tab="home"]');
    await expectText("home verdict", "Short by $400", "1 bill comes to $900");
    await shot("03-home");

    await click('[data-tab="shifts"]');
    await expectText("shift list", "9:00 AM to 5:30 PM", "8 hours");
    await expectText("this week's hours", "This week", "32 hours until overtime");
    // Deleting a shift shows Undo instead of an "Are you sure?" box, and Undo puts it back.
    await click("[data-shift]");
    await click('[data-act="delete-shift"]');
    const toastText = await js(`document.getElementById("toast").innerText`);
    if (!/Shift deleted/.test(toastText)) throw new Error("no Undo message after deleting a shift: " + toastText);
    await click('[data-act="toast-undo"]');
    await expectText("shift put back by Undo", "9:00 AM to 5:30 PM");
    console.log("ok   delete and undo");
    await click("[data-check]");
    await expectText("paycheck screen", "Before taxes", "$169", "Check my paystub");
    await shot("04-paycheck");

    // The paystub check: the app's own reader (lib/ocr/) reads a picture inside the WebView, with the
    // emulator offline. The picture is drawn here and handed to the photo picker like a real photo.
    await click('[data-act="stub-start"]');
    await expectText("paystub check", "Pick the photo", "Type the numbers in myself");
    await js(`new Promise(function (resolve) {
      var lines = ["MAPLE STREET DINER LLC", "Pay Date: 11/27/2026", "Regular 18.00 8.00 144.00", "Gross Pay 169.00", "Net Pay 143.65"];
      var cv = document.createElement("canvas"); cv.width = 1200; cv.height = 120 + lines.length * 70;
      var c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, cv.width, cv.height);
      c.fillStyle = "#111"; c.font = "40px sans-serif";
      lines.forEach(function (l, i) { c.fillText(l, 40, 90 + i * 70); });
      cv.toBlob(function (b) {
        var dt = new DataTransfer(); dt.items.add(new File([b], "stub.png", { type: "image/png" }));
        var input = document.getElementById("f-stub"); input.files = dt.files;
        input.dispatchEvent(new Event("change", { bubbles: true })); resolve(true);
      }, "image/png");
    })`);
    let read = "";
    for (let i = 0; i < 180 && !/found these on your paystub|couldn't find the numbers/.test(read); i++) { await sleep(500); read = await text(); }
    await shot("04b-paystub-read");
    if (!/found these on your paystub/.test(read)) throw new Error("the paystub reader didn't read the picture: " + read.slice(0, 400));
    const got = await js(`[document.getElementById("s-gross").value, document.getElementById("s-net").value, document.getElementById("s-reghours").value].join(" ")`);
    if (got !== "169 143.65 8") throw new Error("the paystub reader read the wrong numbers: " + got);
    console.log("ok   paystub read on the phone, offline: " + got);
    await click('[data-act="back"]');
    await expectText("back on the paycheck", "Before taxes", "Check my paystub");

    await click('[data-tab="bills"]');
    await click("[data-paid]");
    await expectText("bill marked paid", "Marked paid", "Undo");
    const money = await js(`JSON.parse(localStorage.getItem("paydaylife.v1")).moneyNow`);
    if (money !== -400) throw new Error("marking rent paid should leave -$400, got " + money);
    console.log("ok   money went down by the bill");

    // Saved data survives a reload.
    await js(`location.reload(); true`);
    await sleep(2500);
    await expectText("data kept after reload", "Next payday", "$143.65");
    await click('[data-tab="settings"]');
    await expectText("settings", "Backup", "Save a backup");
    await click('[data-tab="bills"]');
    console.log("WebView walk-through passed.");
  }
} catch (e) {
  console.log("::error::" + e.message);
  await shot("failed");
  ws.close();
  process.exit(1);
}
ws.close();
