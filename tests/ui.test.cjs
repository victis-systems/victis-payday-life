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

function open(seed) {
  let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const pay = fs.readFileSync(path.join(root, "pay.js"), "utf8");
  html = html.replace('<script src="pay.js"></script>', () => "<script>" + pay + "</script>");
  const errors = [];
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
    },
  });
  const w = dom.window, d = w.document;
  open.all.push(w);
  const api = {
    w, d, errors, sent, downloads,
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
