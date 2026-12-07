// Runs the real index.html and pay.js in jsdom (no browser, no network) and walks through the app:
// setup, clocking in and out, a shift with tips, the money you have, a bill, the verdict, a paycheck,
// marking the bill paid, the Back hook, backups, the CSV export guard and the paystub check (with the photo
// reader stubbed) and Report a bug. Nothing but Report a bug may call fetch or XMLHttpRequest, and its
// test fakes the intake.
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
  html = inline(html);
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
      w.XMLHttpRequest = class { open(method, url) { sent.push({ url, opts: { method } }); } send() {} setRequestHeader() {} };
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

// The page loads pay.js and paystub.js with <script src>; jsdom gets them inline.
function inline(html) {
  for (const f of ["pay.js", "paystub.js"]) {
    const code = fs.readFileSync(path.join(root, f), "utf8");
    const tag = '<script src="' + f + '"></script>';
    assert.ok(html.includes(tag), "index.html loads " + f);
    html = html.replace(tag, () => "<script>" + code + "</script>");
  }
  return html;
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
  assert.equal(app.sent.length, 0, "nothing goes online");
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

test("the paycheck screen offers the paystub check, which needs no internet", () => {
  const app = open();
  setUp(app);
  app.click("[data-check]");
  assert.match(app.text(), /Check my paystub/);
  assert.match(app.text(), /Your phone reads the photo itself\. Nothing leaves your phone\./);
  assert.doesNotMatch(app.text(), /\bAI\b|blocks|internet/i);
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

// ---- The paystub check: the phone reads the photo (Tesseract, stubbed here), then compares ----------------

function fakePhotoPipeline(app) {
  const w = app.w;
  w.Image = class { set src(v) { this.naturalWidth = 1200; this.naturalHeight = 1600; setTimeout(() => this.onload(), 0); } };
  w.HTMLCanvasElement.prototype.getContext = () => ({ fillRect() {}, drawImage() {} });
  w.HTMLCanvasElement.prototype.toDataURL = () => { throw new Error("the photo should not be turned into a data URL"); };
}
// A stand-in for lib/tesseract.min.js: records how the reader was set up and gives back `text`.
function fakeReader(app, text, opts) {
  opts = opts || {};
  const r = { made: [], terminated: 0, images: [] };
  app.w.Tesseract = {
    createWorker: async (lang, oem, options) => {
      r.made.push({ lang, oem, options });
      return {
        recognize: (img) => {
          r.images.push(img);
          options.logger({ status: "recognizing text", progress: 0.5 });
          return opts.hang ? new Promise(() => {}) : Promise.resolve({ data: { text } });
        },
        terminate: () => { r.terminated++; return Promise.resolve(); },
      };
    },
  };
  return r;
}
async function pickStub(app) {
  const input = app.d.getElementById("f-stub");
  assert.ok(input, "missing the photo picker");
  Object.defineProperty(input, "files", { value: [new app.w.File(["x"], "stub.jpg", { type: "image/jpeg" })], configurable: true });
  input.dispatchEvent(new app.w.Event("change", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 60));
}
// The pay period of the next paycheck, as the app works it out.
function nextPeriod(app) {
  const P = app.w.PayMath, s = P.normalize(app.stored().settings);
  return P.periodPaidOnOrAfter(s, P.today());
}
function fmt(ymd) { const [y, m, d] = ymd.split("-"); return m + "/" + d + "/" + y; }

test("the paystub check reads the photo on the phone, lets the numbers be fixed, and points out what doesn't match", async () => {
  const app = open();
  const P = app.w.PayMath, t = P.today();
  setUp(app);
  addShift(app, t, "09:00", "17:30", { "f-break": "30", "f-card": "25" });
  addShift(app, P.addDays(t, -1), "09:00", "17:00");
  const p = nextPeriod(app);
  fakePhotoPipeline(app);
  // OCR-ish text: a stray O for 0 and a missing space. 12 hours paid, 16 logged.
  const reader = fakeReader(app, [
    "SUNNY CAFE LLC   Earnings Statement",
    "Pay Period: " + fmt(p.start) + " - " + fmt(p.end) + "   Pay Date: " + fmt(p.payday),
    "Description Rate Hours Current YTD",
    "Regular 18.0O 12.00 216.00 4,320.00",
    "GrossPay 216.00 4,320.00",
    "Federal Income Tax -20.00",
    "Net Pay 180.00",
  ].join("\n"));

  app.click("[data-tab=home]");
  app.click("[data-check]");
  app.click("[data-act=stub-start]");
  assert.match(app.text(), /Pick the photo/);
  assert.match(app.text(), /The photo never leaves your phone/);
  await pickStub(app);

  // The reader was set up with files from the app's own lib/ folder only.
  assert.equal(reader.made.length, 1);
  const o = reader.made[0].options;
  assert.equal(reader.made[0].lang, "eng");
  assert.equal(o.workerPath, "http://localhost/lib/worker.min.js");
  assert.match(o.corePath, /^http:\/\/localhost\/lib\/tesseract-core-(simd-)?lstm\.js$/);
  assert.equal(o.langPath, "http://localhost/lib");
  assert.equal(o.workerBlobURL, false);
  assert.equal(o.cacheMethod, "none");
  assert.equal(reader.images[0].tagName, "CANVAS", "the photo goes to the reader as a picture, not a file name or URL");
  assert.equal(reader.terminated, 1, "the reader is stopped once it's done");

  // Every number found is in a box that can be fixed.
  assert.match(app.text(), /Your phone found these on your paystub/);
  assert.equal(app.d.getElementById("s-start").value, p.start);
  assert.equal(app.d.getElementById("s-end").value, p.end);
  assert.equal(app.d.getElementById("s-reghours").value, "12");
  assert.equal(app.d.getElementById("s-regrate").value, "18");
  assert.equal(app.d.getElementById("s-gross").value, "216");
  assert.equal(app.d.getElementById("s-net").value, "180");
  assert.equal(app.d.getElementById("s-tips").value, "");
  app.set("s-net", "185,00");
  app.click("[data-act=stub-compare]");

  assert.match(app.text(), /Some things don't match/);
  assert.match(app.text(), /The paystub shows 12 hours\. You logged 16 hours\. That's 4 hours missing, worth about \$72/);
  assert.match(app.text(), /No tips were found on the paystub\. You logged \$25 in card tips/);
  assert.match(app.text(), /Before taxes, the paystub says \$216\. From what you logged it should be about \$313\./);
  assert.match(app.text(), /your state's labor office has the final word/);
  const rec = app.stored().checks[p.payday];
  assert.equal(rec.stubNumbers.net, 185);
  assert.equal(rec.stubNumbers.regHours, 12);
  assert.equal(rec.stubProblems, 2);
  assert.match(rec.stubReply, /4 hours missing/);
  assert.ok(!/data:image|base64/.test(app.w.localStorage.getItem("paydaylife.v1")), "the photo isn't kept");

  // A number can be fixed and compared again.
  app.click("[data-act=stub-edit]");
  app.set("s-reghours", "16");
  app.set("s-gross", "313");
  app.set("s-tips", "25");
  app.click("[data-act=stub-compare]");
  assert.match(app.text(), /Everything Payday Life could check matches what you logged/);
  app.click("[data-act=back]");
  assert.match(app.text(), /Last check, .*Everything Payday Life could check matches/);
  assert.equal(app.sent.length, 0, "no fetch or XMLHttpRequest");
  assert.deepEqual(app.errors, []);
  app.close();
});

test("a photo the phone can't read offers to type the numbers in, and typing works without a photo", async () => {
  const app = open();
  const P = app.w.PayMath, t = P.today();
  setUp(app);
  addShift(app, t, "08:00", "20:00");
  fakePhotoPipeline(app);
  fakeReader(app, "~~ ‘ blurry ..\n,, ::");
  app.click("[data-tab=home]");
  app.click("[data-check]");
  app.click("[data-act=stub-start]");
  await pickStub(app);
  assert.match(app.text(), /Your phone couldn't find the numbers in that photo/);
  assert.equal(app.d.getElementById("s-reghours").value, "");
  app.click("[data-act=back]");

  app.click("[data-act=stub-start]");
  app.click("[data-act=stub-type]");
  assert.match(app.text(), /Type what your paystub says/);
  assert.equal(app.d.querySelector("[data-act=pick-stub]"), null, "no photo needed");
  app.set("s-reghours", "twelve");
  app.click("[data-act=stub-compare]");
  assert.match(app.text(), /Check the number in regular hours/);
  assert.equal(app.d.getElementById("s-reghours").value, "twelve", "what was typed stays, so it can be fixed");
  // 12 hours on one day, weekly overtime only: no overtime. Paid at a lower rate.
  app.set("s-reghours", "12");
  app.set("s-regrate", "17.50");
  app.click("[data-act=stub-compare]");
  assert.match(app.text(), /The paystub pays \$17\.50 an hour\. Payday Life has \$18 an hour/);
  assert.match(app.text(), /Hours match: 12 hours/);
  assert.equal(app.sent.length, 0);
  assert.deepEqual(app.errors, []);
  app.close();
});

test("Back while a photo is being read stops the reader", async () => {
  const app = open();
  setUp(app);
  fakePhotoPipeline(app);
  const reader = fakeReader(app, "", { hang: true });
  app.click("[data-check]");
  app.click("[data-act=stub-start]");
  await pickStub(app);
  assert.match(app.text(), /Reading your paystub/);
  assert.match(app.d.getElementById("stub-progress").textContent, /Reading… 50%/);
  assert.equal(app.w.paydayLifeBack(), true);
  assert.equal(reader.terminated, 1);
  assert.match(app.text(), /Paycheck for/);
  app.close();
});

test("the reader's script is loaded from the app's own lib/ folder, never from the internet", async () => {
  const app = open();
  setUp(app);
  fakePhotoPipeline(app);
  app.click("[data-check]");
  app.click("[data-act=stub-start]");
  await pickStub(app);
  const scripts = [...app.d.querySelectorAll("script[src]")].map((s) => s.src);
  assert.deepEqual(scripts, ["http://localhost/lib/tesseract.min.js"]);
  assert.equal(app.sent.length, 0);
  app.close();
});

test("data saved by the old version with an AI key still loads, and the key is dropped", async () => {
  const app = open();
  setUp(app);
  const seed = app.stored();
  app.close();
  seed.ai = { key: "k_old", balance: 500000, gift: { given: true, creditsLeft: 1, centsLeft: 0 } };
  seed.checks = { [seed.settings.payday]: { stubReply: "Looks right.", stubAt: Date.now() } };
  const old = open(seed);
  old.w.localStorage.setItem("victis.teachBrain", "1");
  assert.match(old.text(), /Next payday/);
  old.click("[data-check]");
  assert.match(old.text(), /Last check, .*Looks right\./);
  old.click("[data-tab=settings]");
  assert.doesNotMatch(old.text(), /\bAI\b|block code|Help teach/);
  assert.equal(old.d.querySelector("[data-act=forget-key]"), null);
  old.click("[data-act=export]");
  const backup = JSON.parse(await blobText(old, old.downloads[0]));
  assert.equal("ai" in backup, false);
  old.set("f-hide", true);
  assert.equal("ai" in old.stored(), false, "gone after the next save");
  assert.equal(old.sent.length, 0);
  assert.deepEqual(old.errors, []);
  old.close();
});

test("the page has no network code at all (only the Report a bug kit goes online)", () => {
  for (const f of ["index.html", "pay.js", "paystub.js"]) {
    const src = fs.readFileSync(path.join(root, f), "utf8");
    assert.doesNotMatch(src, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|https?:\/\/(?!www\.youtube\.com\/|bugs\.victis\.systems\/report\b)[a-z]/i, f);
  }
  // The kit posts to the bug intake and nowhere else.
  const kit = fs.readFileSync(path.join(root, "victis-report-bug.js"), "utf8");
  assert.deepEqual([...new Set(kit.match(/https?:\/\/[a-z0-9.-]+/gi))], ["https://bugs.victis.systems"]);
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
