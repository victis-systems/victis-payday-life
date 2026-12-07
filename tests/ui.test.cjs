// Runs the real index.html and pay.js in jsdom (no browser, no network) and walks through the app:
// setup, clocking in and out, a shift with tips, the money you have, a bill, the verdict, a paycheck,
// marking the bill paid, the Back hook, backups and the CSV export guard.
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const root = path.resolve(__dirname, "..");

function open(seed, opts) {
  opts = opts || {};
  // A fresh start with a pending delete left over: it is tried again right away.
  let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const pay = fs.readFileSync(path.join(root, "pay.js"), "utf8");
  html = html.replace('<script src="pay.js"></script>', () => "<script>" + pay + "</script>");
  // The Report a bug kit, inlined the same way (its comment's closing script tag is escaped so the page still parses).
  const kit = fs.readFileSync(path.join(root, "victis-report-bug.js"), "utf8").replace(/<\/script>/gi, "<\\/script>");
  html = html.replace('<script src="victis-report-bug.js"></script>', () => "<script>" + kit + "</script>");
  const errors = [];
  const native = [];
  native.pending = opts.action || null;
  const sent = [];
  const downloads = [];
  const dom = new JSDOM(html, {
    runScripts: "dangerously",
    url: "http://localhost/",
    pretendToBeVisual: true,
    beforeParse(w) {
      if (seed) w.localStorage.setItem("paydaylife.v1", JSON.stringify(seed));
      w.confirm = () => true;
      w.scrollTo = () => {};
      w.fetch = (url, opts) => { sent.push({ url, opts }); return Promise.reject(new Error("offline")); };
      w.URL.createObjectURL = (blob) => { downloads.push(blob); return "blob:x"; };
      w.URL.revokeObjectURL = () => {};
      w.addEventListener("error", (e) => errors.push(e.message));
      if (opts.native) {
        // A stand-in for the Android app's own code (PaydayPlugin.java).
        w.Capacitor = {
          isNativePlatform: () => true,
          nativePromise: (plugin, method, args) => {
            native.push({ plugin, method, args });
            if (method === "allowNotifications") return Promise.resolve({ granted: opts.allow !== false });
            if (method === "takeAction") { const a = native.pending; native.pending = null; return Promise.resolve(a ? { action: a } : {}); }
            return Promise.resolve();
          },
        };
      }
    },
  });
  const w = dom.window, d = w.document;
  open.all.push(w);
  const api = {
    w, d, errors, sent, downloads, native,
    click(sel) { const el = d.querySelector(sel); assert.ok(el, "missing " + sel); el.click(); },
    set(id, v) { const el = d.getElementById(id); assert.ok(el, "missing #" + id); if (el.type === "checkbox") el.checked = v; else el.value = v; el.dispatchEvent(new w.Event("change", { bubbles: true })); },
    text() { return d.getElementById("app").textContent.replace(/\s+/g, " "); },
    stored() { return JSON.parse(w.localStorage.getItem("paydaylife.v1")); },
    close() { w.close(); },
  };
  return api;
}

// jsdom's Blob has no text(), so read it the old way.
function blobText(app, blob) {
  return new Promise((resolve, reject) => {
    const r = new app.w.FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = reject;
    r.readAsText(blob);
  });
}

open.all = [];
test.afterEach(() => { while (open.all.length) open.all.pop().close(); });

function setUp(app) {
  const P = app.w.PayMath, t = P.today();
  app.click("[data-act=setup]");
  app.set("f-rate", "18");
  app.set("f-sched", "biweekly");
  app.set("f-payday", P.addDays(t, 6));
  app.set("f-covers", P.addDays(t, 1));
  app.click("[data-act=save-setup]");
}

test("walks through setup, a shift, a bill and a paycheck", () => {
  const app = open();
  const P = app.w.PayMath, t = P.today();
  assert.match(app.text(), /Set up my pay/);
  assert.equal(app.d.querySelector("#nav").textContent, "", "no tabs before setup");

  setUp(app);
  assert.match(app.text(), /Next payday/);
  assert.match(app.d.querySelector("#nav").textContent, /Payday.*Shifts.*Bills.*Settings/);

  app.click("[data-act=clock-in]");
  assert.match(app.text(), /On the clock since/);
  app.click("[data-act=break-start]");
  assert.match(app.text(), /On break/);
  app.click("[data-act=break-end]");
  app.click("[data-act=clock-out]");
  assert.match(app.text(), /Clocked out/);
  app.set("f-start", "09:00");
  app.set("f-end", "17:30");
  app.set("f-break", "30");
  app.set("f-cash", "40");
  app.set("f-card", "25");
  app.click("[data-act=save-shift]");
  assert.equal(app.stored().clock, null, "clocking out ends the clock");
  assert.match(app.text(), /\$143\.65/); // (8 h x $18 + $25 card tips) less 15%
  assert.match(app.text(), /\$40 cash tips/);

  app.set("f-have", "500");
  app.click("[data-act=save-have]");
  assert.match(app.text(), /Money you have now: \$500/);

  app.click("[data-tab=bills]");
  app.click("[data-act=add-bill]");
  app.set("f-bname", "Rent");
  app.set("f-bamt", "900");
  app.set("f-brep", "monthly");
  app.set("f-bday", String(P.parse(P.addDays(t, 3)).getDate()));
  app.click("[data-act=save-bill]");
  assert.match(app.text(), /Rent · \$900/);

  app.click("[data-tab=home]");
  assert.match(app.text(), /Short by \$400/);

  app.click("[data-tab=shifts]");
  assert.match(app.text(), /9:00 AM to 5:30 PM/);
  app.click("[data-check]");
  assert.match(app.text(), /Before taxes\$169/);
  assert.match(app.text(), /Regular pay8 hours · \$144/);

  app.click("[data-tab=bills]");
  app.click("[data-paid]");
  assert.equal(app.stored().moneyNow, -400);
  app.click("[data-unpaid]");
  assert.equal(app.stored().moneyNow, 500);

  assert.deepEqual(app.errors, []);
  assert.equal(app.sent.length, 0, "nothing goes online without the paystub check");
  app.close();
});

test("Back closes the top screen first, then lets Android handle it", () => {
  const app = open();
  setUp(app);
  app.click("[data-tab=bills]");
  app.click("[data-act=add-bill]");
  assert.equal(app.w.paydayLifeBack(), true);
  assert.match(app.text(), /Add a bill/);
  assert.equal(app.d.getElementById("f-bname"), null);
  assert.equal(app.w.paydayLifeBack(), false);
  app.close();
});

test("setup refuses dates that don't make sense", () => {
  const app = open();
  const P = app.w.PayMath, t = P.today();
  app.click("[data-act=setup]");
  app.set("f-rate", "18");
  app.set("f-payday", P.addDays(t, 2));
  app.set("f-covers", P.addDays(t, 5));
  app.click("[data-act=save-setup]");
  assert.match(app.text(), /on or before payday/);
  app.close();
});

test("a shift longer than 20 hours is refused", () => {
  const app = open();
  setUp(app);
  app.click("[data-act=add-shift]");
  app.set("f-start", "06:00");
  app.set("f-end", "05:00");
  app.click("[data-act=save-shift]");
  assert.match(app.text(), /more than 20 hours/);
  app.close();
});

test("the CSV export stops a note from running as a spreadsheet formula", async () => {
  const app = open();
  setUp(app);
  app.click("[data-act=add-shift]");
  app.set("f-start", "09:00");
  app.set("f-end", "12:00");
  app.set("f-note", "=HYPERLINK(\"x\")");
  app.click("[data-act=save-shift]");
  app.click("[data-tab=settings]");
  app.click("[data-act=export-csv]");
  const csv = await blobText(app, app.downloads[0]);
  assert.match(csv, /"'=HYPERLINK\(""x""\)"/);
  app.close();
});

test("the paystub check asks for AI blocks before sending anything", () => {
  const app = open();
  setUp(app);
  app.click("[data-check]");
  assert.match(app.text(), /Check my paystub with AI/);
  assert.match(app.text(), /one part of Payday Life that uses the internet/);
  assert.equal(app.sent.length, 0);
  app.close();
});

test("a backup restores everything", async () => {
  const app = open();
  setUp(app);
  app.click("[data-act=add-shift]");
  app.set("f-start", "09:00");
  app.set("f-end", "13:00");
  app.click("[data-act=save-shift]");
  app.click("[data-tab=settings]");
  app.click("[data-act=export]");
  const backup = JSON.parse(await blobText(app, app.downloads[0]));
  assert.equal(backup.app, "payday-life");
  assert.equal(backup.shifts.length, 1);
  app.close();

  const fresh = open(backup);
  assert.match(fresh.text(), /Next payday/);
  fresh.click("[data-tab=shifts]");
  assert.match(fresh.text(), /9:00 AM to 1:00 PM/);
  fresh.close();
});

test("a block code makes an AI key, then adds the credits", async () => {
  const app = open();
  setUp(app);
  const calls = [];
  app.w.fetch = (url, opts) => {
    calls.push([opts.method, url.replace("https://systems-api.victis.systems/api", ""), opts.headers.Authorization || ""]);
    const reply = (status, body) => Promise.resolve({ status, text: () => Promise.resolve(JSON.stringify(body)) });
    if (url.endsWith("/key")) return reply(201, { key: "k_test", balance: 0 });
    if (url.endsWith("/wallet/redeem")) return reply(200, { balance: 500000 });
    return reply(404, {});
  };
  app.click("[data-tab=settings]");
  app.set("f-code", "VB-TEST-TEST-TEST-TEST");
  app.click("[data-act=redeem]");
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(calls, [["POST", "/key", ""], ["POST", "/wallet/redeem", "Key k_test"]]);
  assert.equal(app.stored().ai.key, "k_test");
  assert.match(app.text(), /AI balance 500,000 credits/);
});

// ---- What people ask for in other F-Droid shift and money apps --------------------------------------------

function addShift(app, date, start, end, more) {
  app.click("[data-tab=shifts]");
  app.click("[data-act=add-shift]");
  if (date) app.set("f-date", date);
  app.set("f-start", start);
  app.set("f-end", end);
  for (const k in more || {}) app.set(k, more[k]);
  app.click("[data-act=save-shift]");
}

test("amounts can be typed with a decimal comma", () => {
  const app = open();
  const P = app.w.PayMath, t = P.today();
  app.click("[data-act=setup]");
  app.set("f-rate", "15,50");
  app.set("f-payday", P.addDays(t, 6));
  app.set("f-covers", P.addDays(t, 1));
  app.click("[data-act=save-setup]");
  assert.equal(app.stored().settings.rate, 15.5);
  addShift(app, t, "09:00", "13:00", { "f-cash": "10,50", "f-card": "1.234,56" });
  const sh = app.stored().shifts[0];
  assert.equal(sh.cashTips, 10.5);
  assert.equal(sh.cardTips, 1234.56);
  app.click("[data-tab=home]");
  app.set("f-have", "1,050");
  app.click("[data-act=save-have]");
  assert.equal(app.stored().moneyNow, 1050);
  assert.deepEqual(app.errors, []);
  app.close();
});

test("deleting a shift or a bill can be undone", () => {
  const app = open();
  const P = app.w.PayMath, t = P.today();
  setUp(app);
  addShift(app, t, "09:00", "17:00");
  app.click("[data-shift]");
  app.click("[data-act=delete-shift]");
  assert.equal(app.stored().shifts.length, 0);
  assert.match(app.d.getElementById("toast").textContent, /Shift deleted/);
  app.click("[data-act=toast-undo]");
  assert.equal(app.stored().shifts.length, 1);

  app.click("[data-tab=bills]");
  app.click("[data-act=add-bill]");
  app.set("f-bname", "Phone");
  app.set("f-bamt", "40");
  app.click("[data-act=save-bill]");
  app.click("[data-bill]");
  app.click("[data-act=delete-bill]");
  assert.equal(app.stored().bills.length, 0);
  app.click("[data-act=toast-undo]");
  assert.equal(app.stored().bills.length, 1);
  assert.match(app.text(), /Phone · \$40/);
  app.close();
});

test("a wrong clock-in time can be fixed, and a mistaken clock-in cancelled and undone", () => {
  const app = open();
  setUp(app);
  app.click("[data-act=clock-in]");
  const before = app.stored().clock.startedAt;
  app.click("[data-act=clock-fix]");
  const d = new app.w.Date(before - 45 * 60000);
  const pad = (n) => String(n).padStart(2, "0");
  app.set("f-cdate", d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()));
  app.set("f-ctime", pad(d.getHours()) + ":" + pad(d.getMinutes()));
  app.click("[data-act=save-clockfix]");
  const after = app.stored().clock.startedAt;
  assert.ok(before - after > 40 * 60000, "start moved earlier");
  assert.match(app.text(), /On the clock since/);

  app.click("[data-act=clock-fix]");
  app.set("f-ctime", "23:59");
  app.set("f-cdate", app.w.PayMath.addDays(app.w.PayMath.today(), 1));
  app.click("[data-act=save-clockfix]");
  assert.match(app.text(), /hasn't happened yet/);

  app.click("[data-act=cancel-clock]");
  assert.equal(app.stored().clock, null);
  app.click("[data-act=toast-undo]");
  assert.ok(app.stored().clock, "undo puts the clock back");
  app.close();
});

test("a new shift can take the last shift's times, and a shift can be copied to another day", () => {
  const app = open();
  const P = app.w.PayMath, t = P.today();
  setUp(app);
  addShift(app, P.addDays(t, -1), "10:00", "18:30", { "f-break": "30" });
  app.click("[data-act=add-shift]");
  assert.match(app.text(), /Same times as last shift: 10:00 AM to 6:30 PM/);
  app.click("[data-act=fill-last]");
  assert.equal(app.d.getElementById("f-start").value, "10:00");
  assert.equal(app.d.getElementById("f-end").value, "18:30");
  assert.equal(app.d.getElementById("f-break").value, "30");
  app.click("[data-act=save-shift]");
  assert.equal(app.stored().shifts.length, 2);

  app.click("[data-shift]");
  app.click("[data-act=copy-shift]");
  assert.equal(app.d.getElementById("f-start").value, "10:00");
  app.set("f-date", P.addDays(t, -2));
  app.click("[data-act=save-shift]");
  assert.equal(app.stored().shifts.length, 3);
  assert.deepEqual(app.errors, []);
  app.close();
});

test("this week's hours show how many are left before overtime", () => {
  const app = open();
  const t = app.w.PayMath.today();
  setUp(app);
  addShift(app, t, "08:00", "18:00");
  assert.match(app.text(), /This week, since .*: 10 hours · 30 hours until overtime/);
  app.click("[data-tab=home]");
  assert.match(app.text(), /10 hours · 30 hours until overtime/);
  app.close();
});

test("times follow the 24-hour setting", () => {
  const app = open();
  const t = app.w.PayMath.today();
  setUp(app);
  addShift(app, t, "09:00", "17:30");
  assert.match(app.text(), /9:00 AM to 5:30 PM/);
  app.click("[data-tab=settings]");
  app.set("f-clockfmt", "24");
  app.click("[data-tab=shifts]");
  assert.match(app.text(), /09:00 to 17:30/);
  assert.equal(app.stored().prefs.clock, "24");
  app.close();
});

test("a pay change counts from the day it starts; older shifts keep the old pay", () => {
  const app = open();
  const P = app.w.PayMath, t = P.today();
  setUp(app);
  addShift(app, P.addDays(t, -3), "09:00", "17:00");
  addShift(app, t, "09:00", "17:00");
  app.click("[data-tab=settings]");
  app.click("[data-act=setup]");
  app.set("f-rate", "20");
  app.set("f-ratefrom", P.addDays(t, -1));
  app.click("[data-act=save-setup]");
  const s = app.stored();
  assert.equal(s.settings.rate, 20);
  const old = s.shifts.find((x) => x.date === P.addDays(t, -3)), now = s.shifts.find((x) => x.date === t);
  assert.equal(old.rate, 18, "the older shift keeps $18");
  assert.equal(now.rate, null, "the new shift uses the new pay");
  app.close();
});

test("amounts on the Payday screen can be hidden", () => {
  const app = open();
  setUp(app);
  app.set("f-have", "500");
  app.click("[data-act=save-have]");
  assert.match(app.text(), /\$500/);
  app.click("[data-act=toggle-hide]");
  assert.doesNotMatch(app.text(), /\$500/);
  assert.match(app.text(), /Show amounts/);
  assert.equal(app.stored().prefs.hide, true);
  app.click("[data-act=toggle-hide]");
  assert.match(app.text(), /\$500/);
  app.close();
});

const tick = () => new Promise((r) => setTimeout(r, 400));

test("overtime follows where you work, and you can set your own", () => {
  const app = open();
  const P = app.w.PayMath, t = P.today();
  app.click("[data-act=setup]");
  app.set("f-rate", "20");
  app.set("f-sched", "biweekly");
  app.set("f-payday", P.addDays(t, 6));
  app.set("f-covers", P.addDays(t, 1));
  app.set("f-otplace", "CA");
  assert.match(app.d.getElementById("ot-summary").textContent, /8 hours a day or 40 a week/);
  assert.match(app.d.getElementById("ot-summary").textContent, /not legal advice/);
  assert.equal(app.d.getElementById("ot-custom").hidden, true);
  app.click("[data-act=save-setup]");
  assert.equal(app.stored().settings.otPlace, "CA");
  addShift(app, t, "06:00", "20:00");
  app.click("[data-tab=shifts]");
  assert.match(app.text(), /6 hours overtime/);
  app.click("[data-check]");
  assert.match(app.text(), /2 hours at double pay/);
  assert.match(app.text(), /Overtime rule used: Overtime after 8 hours a day/);

  app.click("[data-tab=settings]");
  app.click("[data-act=setup]");
  app.set("f-otplace", "custom");
  assert.equal(app.d.getElementById("ot-custom").hidden, false);
  app.set("f-otw", "45");
  app.set("f-otd", "0");
  app.click("[data-act=save-setup]");
  const s = app.stored().settings;
  assert.equal(s.otPlace, "custom");
  assert.equal(s.otWeekly, 45);
  app.click("[data-tab=shifts]");
  assert.doesNotMatch(app.text(), /overtime\)/, "no daily overtime with their own rule");
  assert.deepEqual(app.errors, []);
  app.close();
});

test("in a browser, reminders and the widget are only described", () => {
  const app = open();
  setUp(app);
  app.click("[data-tab=settings]");
  assert.match(app.text(), /Reminders and the home-screen widget are in the Payday Life Android app/);
  assert.equal(app.d.getElementById("f-remind"), null);
  app.close();
});

test("in the app, reminders ask for notifications, then go to the phone with the widget", async () => {
  const app = open(null, { native: true });
  const P = app.w.PayMath, t = P.today();
  setUp(app);
  app.click("[data-tab=bills]");
  app.click("[data-act=add-bill]");
  app.set("f-bname", "Rent");
  app.set("f-bamt", "900");
  app.set("f-brep", "monthly");
  app.set("f-bday", String(P.parse(P.addDays(t, 3)).getDate()));
  app.click("[data-act=save-bill]");
  app.click("[data-tab=settings]");
  app.set("f-remind", true);
  await tick();
  assert.ok(app.native.some((c) => c.method === "allowNotifications"));
  assert.equal(app.stored().remind.on, true);
  assert.match(app.text(), /The day before a bill is due/);
  await tick();
  const last = app.native.filter((c) => c.method === "update").pop();
  assert.ok(last, "the widget and reminders went to the phone");
  assert.match(last.args.widget.payday, /\w/);
  assert.match(last.args.widget.amount, /\$/);
  assert.match(last.args.widget.week, /This week/);
  const rent = last.args.reminders.find((r) => /Rent is due tomorrow/.test(r.title));
  assert.ok(rent, "a reminder the day before rent");
  assert.match(rent.text, /\$900/);
  assert.ok(last.args.reminders.some((r) => r.title === "Payday today"));
  // Hidden amounts stay hidden on the widget and in reminders too.
  app.click("[data-tab=home]");
  app.click("[data-act=toggle-hide]");
  await tick();
  const hid = app.native.filter((c) => c.method === "update").pop();
  assert.doesNotMatch(hid.args.widget.amount + JSON.stringify(hid.args.reminders), /\$\d/);
  app.close();
});

test("reminders stay off when notifications aren't allowed", async () => {
  const app = open(null, { native: true, allow: false });
  setUp(app);
  app.click("[data-tab=settings]");
  app.set("f-remind", true);
  await tick();
  assert.equal(app.stored().remind.on, false);
  assert.equal(app.d.getElementById("f-remind").checked, false);
  app.close();
});

test("the widget's Clock in button clocks in, and a still-on-the-clock reminder is set", async () => {
  const seed = (() => { const a = open(); setUp(a); const d = a.stored(); a.close(); return d; })();
  seed.remind = { on: true, time: "09:00", payday: true, bills: true, clock: true, clockHours: 9 };
  const app = open(seed, { native: true, action: "clock-in" });
  await tick();
  assert.ok(app.stored().clock, "clocked in from the widget");
  assert.match(app.text(), /On the clock since/);
  await tick();
  const last = app.native.filter((c) => c.method === "update").pop();
  assert.equal(last.args.widget.clockedIn, true);
  const nudge = last.args.reminders.find((r) => r.title === "Still on the clock?");
  assert.ok(nudge);
  assert.equal(nudge.action, "clock-out");
  assert.ok(Math.abs(nudge.at - (app.stored().clock.startedAt + 9 * 3600000)) < 5);
  // Tapping that reminder opens the clock-out screen.
  app.native.pending = "clock-out";
  app.w.__paydayAction();
  await tick();
  assert.match(app.text(), /Clocked out/);
  app.close();
});

// ---- Help teach the Victis AI: off by default, teach only while on, and turning it off deletes what was taught ----

function fakePhotoPipeline(app) {
  const w = app.w;
  w.Image = class { set src(v) { this.naturalWidth = 10; this.naturalHeight = 10; setTimeout(() => this.onload(), 0); } };
  w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {} });
  w.HTMLCanvasElement.prototype.toDataURL = () => "data:image/jpeg;base64,QUJD";
}
async function pickStub(app) {
  const input = app.d.getElementById("f-stub");
  Object.defineProperty(input, "files", { value: [new app.w.File(["x"], "stub.jpg", { type: "image/jpeg" })], configurable: true });
  input.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 20));
}
function fakeBrain(app) {
  const calls = [];
  app.w.fetch = (url, opts) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    calls.push({ method: opts.method, path: url.replace("https://systems-api.victis.systems/api", ""), auth: opts.headers.Authorization || "", body });
    const reply = (status, b) => Promise.resolve({ status, text: () => Promise.resolve(JSON.stringify(b)) });
    if (url.endsWith("/ai/payday.paystub")) {
      return reply(200, Object.assign({ ok: true, reply: "Looks right.", balance: 1000 },
        body.teach ? { taught: true, free: true, teachGift: { given: true, creditsLeft: 200000, centsLeft: 2, givenNow: true } } : {}));
    }
    if (url.endsWith("/ai/teach") && opts.method === "DELETE") return reply(200, { deleted: 1 });
    return reply(404, {});
  };
  return calls;
}

test("Help teach the Victis AI is off by default, and the paystub check sends teach only while it is on", async () => {
  const app = open();
  setUp(app);
  const seed = app.stored();
  seed.ai = { key: "k_test", balance: 500000 };
  app.close();

  const off = open(seed);
  fakePhotoPipeline(off);
  const calls = fakeBrain(off);
  off.click("[data-tab=settings]");
  assert.equal(off.d.getElementById("f-teach").checked, false);
  assert.match(off.text(), /Off unless you turn it on\./);
  off.click("[data-tab=home]");
  off.click("[data-check]");
  await pickStub(off);
  assert.match(off.text(), /Victis doesn't keep the photo or your numbers/);
  off.click("[data-act=send-stub]");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/ai/payday.paystub");
  assert.equal("teach" in calls[0].body, false, "no teach while off");

  off.click("[data-tab=settings]");
  off.set("f-teach", true);
  assert.equal(off.w.localStorage.getItem("victis.teachBrain"), "1");
  off.click("[data-tab=home]");
  off.click("[data-check]");
  await pickStub(off);
  assert.match(off.text(), /Help teach the Victis AI is on/);
  off.click("[data-act=send-stub]");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(calls[1].body.teach, true, "teach while on");
  assert.match(off.d.getElementById("toast").textContent, /You got 3¢ of free AI, one time\./);
  off.click("[data-tab=settings]");
  assert.match(off.text(), /Free start left: 2¢/);
  assert.deepEqual(off.errors, []);
});

test("turning Help teach the Victis AI off calls DELETE /api/ai/teach, and retries later when offline", async () => {
  const app = open();
  setUp(app);
  const seed = app.stored();
  seed.ai = { key: "k_test", balance: 500000 };
  app.close();

  const a = open(seed);
  a.w.localStorage.setItem("victis.teachBrain", "1");
  const calls = fakeBrain(a);
  a.click("[data-tab=settings]");
  assert.equal(a.d.getElementById("f-teach").checked, true);
  a.set("f-teach", false);
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(calls.map((c) => [c.method, c.path, c.auth]), [["DELETE", "/ai/teach", "Key k_test"]]);
  assert.equal(a.w.localStorage.getItem("victis.teachBrain"), null);
  assert.match(a.text(), /Turned off\. Everything this app taught the Victis AI was deleted\./);
  assert.equal(a.w.localStorage.getItem("victis.teachForgetPending"), null);

  // Offline: stays off, keeps a pending delete, and tries again on the next start.
  a.w.localStorage.setItem("victis.teachBrain", "1");
  a.click("[data-tab=home]");
  a.click("[data-tab=settings]");
  a.w.fetch = () => Promise.reject(new Error("offline"));
  a.set("f-teach", false);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(a.w.localStorage.getItem("victis.teachForgetPending"), "1");
  assert.match(a.text(), /deleted the next time the app is online/);
  a.close();

  // A fresh start with a pending delete left over: it is tried again right away.
  let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const pay = fs.readFileSync(path.join(root, "pay.js"), "utf8");
  html = html.replace('<script src="pay.js"></script>', () => "<script>" + pay + "</script>");
  const sent = [];
  const dom = new JSDOM(html, {
    runScripts: "dangerously", url: "http://localhost/", pretendToBeVisual: true,
    beforeParse(w) {
      w.localStorage.setItem("paydaylife.v1", JSON.stringify(seed));
      w.localStorage.setItem("victis.teachForgetPending", "1");
      w.scrollTo = () => {};
      w.fetch = (url, opts) => { sent.push([opts.method, url.replace("https://systems-api.victis.systems/api", "")]); return Promise.resolve({ status: 200, text: () => Promise.resolve('{"deleted":0}') }); };
    },
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(sent, [["DELETE", "/ai/teach"]]);
  assert.equal(dom.window.localStorage.getItem("victis.teachForgetPending"), null);
  dom.window.close();
});

test("Report a bug in Settings: sends online, waits offline, and sends by itself when back online", async () => {
  // The bug intake is faked: nothing here reaches the real https://bugs.victis.systems (its limits are shared).
  let online = true;
  const posts = [];
  const app = open();
  setUp(app);
  const w = app.w, d = app.d;
  Object.defineProperty(w.navigator, "onLine", { configurable: true, get: () => online });
  Object.defineProperty(w.navigator, "userAgent", { configurable: true, get: () => "Mozilla/5.0 (Linux; Android 16; Pixel) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Mobile Safari/537.36" });
  w.fetch = (url, opts) => {
    if (!online) return Promise.reject(new Error("offline"));
    posts.push({ url, method: opts.method, body: JSON.parse(opts.body), credentials: opts.credentials });
    return Promise.resolve({ ok: true, status: 202 });
  };
  const wait = async (cond, what) => { for (let i = 0; i < 100 && !cond(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(cond(), what); };
  const write = (text) => { const ta = d.getElementById("vrb-text"); ta.value = text; ta.dispatchEvent(new w.Event("input", { bubbles: true })); };
  const status = () => d.querySelector(".vrb [role=status]").textContent;

  // The version sent is the app's real version.
  const gradle = fs.readFileSync(path.join(root, "android-app/android/app/build.gradle"), "utf8");
  const version = /versionName "([^"]+)"/.exec(gradle)[1];
  assert.match(fs.readFileSync(path.join(root, "index.html"), "utf8"), new RegExp('var APP_VERSION = "' + version.replace(/\./g, "\.") + '"'));
  // The kit is the unchanged master copy.
  const master = path.resolve(root, "../_kits/report-bug/web/victis-report-bug.js");
  if (fs.existsSync(master)) assert.equal(fs.readFileSync(path.join(root, "victis-report-bug.js"), "utf8").replace(/\r\n/g, "\n"), fs.readFileSync(master, "utf8").replace(/\r\n/g, "\n"));

  app.click("[data-tab=settings]");
  app.click("[data-act=report-bug]");
  assert.ok(d.querySelector(".vrb-back"), "the Report a bug screen opens");
  assert.match(d.querySelector(".vrb").textContent, /Payday Life/);
  assert.equal(d.querySelector(".vrb-send").disabled, true, "Send is off until there are real words");

  // Online: one report with only the app, the version, the Android version and the words.
  write("The overtime on my second shift came out wrong.");
  assert.match(d.querySelector(".vrb-what").textContent, new RegExp("Version: " + version.replace(/\./g, "\.")));
  assert.match(d.querySelector(".vrb-what").textContent, /Android 16/);
  d.querySelector(".vrb-send").click();
  await wait(() => /sent/.test(status()), "says it was sent");
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, "https://bugs.victis.systems/report");
  assert.equal(posts[0].method, "POST");
  assert.equal(posts[0].credentials, "omit");
  assert.deepEqual(posts[0].body, { app: "victis-payday-life", version, android: "16", description: "The overtime on my second shift came out wrong." });
  assert.equal(w.VictisReportBug.pendingCount(), 0);
  // Android's Back closes the screen first and stays in Settings.
  assert.equal(w.paydayLifeBack(), true);
  assert.equal(d.querySelector(".vrb-back"), null);
  assert.match(app.text(), /Settings/);

  // Offline: it waits on the phone.
  online = false;
  app.click("[data-act=report-bug]");
  write("The widget still shows last week's hours.");
  d.querySelector(".vrb-send").click();
  await wait(() => /offline/.test(status()), "says it waits");
  assert.equal(w.VictisReportBug.pendingCount(), 1);
  assert.equal(posts.length, 1, "nothing sent while offline");
  w.paydayLifeBack();

  // Back online: it sends by itself.
  online = true;
  w.dispatchEvent(new w.Event("online"));
  await wait(() => w.VictisReportBug.pendingCount() === 0, "the waiting report went");
  assert.equal(posts.length, 2);
  assert.equal(posts[1].body.description, "The widget still shows last week's hours.");
  assert.deepEqual(app.errors, []);
});
