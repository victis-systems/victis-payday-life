// Tests for paystub.js: finding the numbers in the text the phone reads off a paystub photo (made-up paystubs,
// with the mistakes a photo reader makes), and comparing them with what was logged, using the real pay math.
//   npm test
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../pay.js");
const S = require("../paystub.js");

const pick = (o) => { const out = {}; for (const k of S.FIELDS) out[k] = o[k]; return out; };

test("a clean earnings statement with current and year-to-date columns", () => {
  const text = `MAPLE STREET DINER LLC
Earnings Statement
Employee: Sample Worker   Check No. 10482
Pay Period: 11/10/2026 - 11/23/2026   Pay Date: 11/27/2026
Earnings   Rate   Hours   Current   YTD
Regular    15.00  72.50   1,087.50  22,410.00
Overtime   22.50   4.00      90.00     512.25
Charged Tips               210.35   4,118.40
Gross Pay                1,387.85  27,040.65
Federal Income Tax        -110.00
Social Security            -86.05
Net Pay                  1,171.68`;
  const r = S.read(text, { rate: 15, mult: 1.5 });
  assert.deepEqual(pick(r), {
    periodStart: "2026-11-10", periodEnd: "2026-11-23", payDate: "2026-11-27",
    regHours: 72.5, regRate: 15, otHours: 4, otRate: 22.5, tips: 210.35, gross: 1387.85, net: 1171.68,
  });
  assert.equal(r.found, 10);
});

test("photo-reading mistakes: O for 0, l for 1, a comma read as a dot, spaces inside numbers, a short year", () => {
  const text = `Northside Car Wash
Pay Period 11/1O/2026 thru 11/23/2026
Pay Date 11-27-26
Regu1ar  15.00  72,50  1.087.50
0vertime 22.50  4.0O  90.00
Gross Pay $ 1, 177.50
Net Pay $ 1, 0O2.21`;
  const r = S.read(text, { rate: 15, mult: 1.5 });
  assert.deepEqual(pick(r), {
    periodStart: "2026-11-10", periodEnd: "2026-11-23", payDate: "2026-11-27",
    regHours: 72.5, regRate: 15, otHours: 4, otRate: 22.5, tips: null, gross: 1177.5, net: 1002.21,
  });
});

test("dates in a heading row, hours before rate, double time, card and cash tips, and a tip credit that isn't tips", () => {
  const text = `RIVERSIDE GRILL INC.          ADVICE OF DEPOSIT
Employee  J. Sample     ID 00417
Period Start   Period End   Pay Date
10/26/2026  11/08/2026  11/13/2026
Earnings          Hours     Rate      Amount     YTD
Hourly Wage       70.00     7.25      507.50     11,200.00
Overtime          6.00     10.875     65.25      300.10
Double Time       2.00     14.50      29.00
Credit Card Tips                      312.40     6,020.00
Cash Tips Reported                    85.00
Tip Credit                            -60.00
Hours Worked      78.00
Gross Pay                             914.15     17,520.10
Net Pay                               771.02`;
  const r = S.read(text, { rate: 7.25, mult: 1.5 });
  assert.deepEqual(pick(r), {
    periodStart: "2026-10-26", periodEnd: "2026-11-08", payDate: "2026-11-13",
    regHours: 70, regRate: 7.25, otHours: 8, otRate: 10.875, tips: 312.4, gross: 914.15, net: 771.02,
  });
  assert.equal(r.cashTips, 85, "cash tips are kept apart from tips paid on the check");
  assert.equal(r.dtRate, 14.5);
});

test("month names, @ and /hr, and Take Home Pay", () => {
  const text = `HILLTOP CLINIC
Pay Begin Date: 12/01/2026  Pay End Date: 12/15/2026  Check Date: December 18, 2026
Hourly 86.67 hrs @ 23.08/hr 2,000.34
Total Gross 2,000.34
Take Home Pay 1,612.10`;
  const r = S.read(text, { rate: 23.08, mult: 1.5 });
  assert.deepEqual(pick(r), {
    periodStart: "2026-12-01", periodEnd: "2026-12-15", payDate: "2026-12-18",
    regHours: 86.67, regRate: 23.08, otHours: null, otRate: null, tips: null, gross: 2000.34, net: 1612.1,
  });
});

test("a summary heading row lines its values up with the columns, deductions included", () => {
  const text = `Sunny Cafe
Period Beginning: 11/1O/2O26
Period Ending: 11/23/2026
Check Date: Nov 27, 2026
Earnings      Hours   Rate     This Period
Reg            72.5O  15.0O   1,O87.5O
O/T             4.0   15.00      60.00
Tips                             150.00
Gross Pay Taxes Deductions Net Pay
1,297.50 216.17 0.00 1,081.33`;
  const r = S.read(text, { rate: 15, mult: 1.5 });
  assert.deepEqual(pick(r), {
    periodStart: "2026-11-10", periodEnd: "2026-11-23", payDate: "2026-11-27",
    regHours: 72.5, regRate: 15, otHours: 4, otRate: 15, tips: 150, gross: 1297.5, net: 1081.33,
  });
});

test("short labels (REG, OT 1.5) and a period written 'to', with the hourly pay telling rate from hours", () => {
  const text = `Big Box Store #112
Statement for period 11/02/2026 to 11/15/2026
REG 32.00 16.50 528.00
OT 1.5 24.75 3.50 86.63
Gross 614.63
Net 523.19`;
  const r = S.read(text, { rate: 16.5, mult: 1.5 });
  assert.equal(r.regHours, 32);
  assert.equal(r.regRate, 16.5);
  assert.equal(r.otHours, 3.5);
  assert.equal(r.otRate, 24.75);
  assert.equal(r.gross, 614.63);
  assert.equal(r.net, 523.19);
  assert.equal(r.periodStart, "2026-11-02");
  assert.equal(r.periodEnd, "2026-11-15");
});

test("text with no paystub in it finds nothing", () => {
  for (const text of ["", "~~ ‘ blurry ..\n,, ::", "Hello world\nThe quick brown fox", "Oil Sales SOS"]) {
    const r = S.read(text, { rate: 15 });
    assert.equal(r.found, 0, JSON.stringify(text));
  }
});

test("single numbers and dates read the way people and photo readers write them", () => {
  assert.equal(S.readNumber("1,087.50"), 1087.5);
  assert.equal(S.readNumber("$1087.5"), 1087.5);
  assert.equal(S.readNumber("1.087,50"), 1087.5);
  assert.equal(S.readNumber("1O87.5O"), 1087.5);
  assert.equal(S.readNumber("(110.00)"), -110);
  assert.equal(S.readNumber("-86.05"), -86.05);
  assert.equal(S.readNumber("Oil"), null);
  assert.equal(S.readNumber("SS"), null);
  assert.equal(S.readDate("11/23/2026"), "2026-11-23");
  assert.equal(S.readDate("11-23-26"), "2026-11-23");
  assert.equal(S.readDate("2026-11-23"), "2026-11-23");
  assert.equal(S.readDate("23/11/2026"), "2026-11-23");
  assert.equal(S.readDate("11/1O/2O26"), "2026-11-10");
  assert.equal(S.readDate("02/30/2026"), null);
  assert.equal(S.readDate("1.5"), null);
});

// ---- Comparing with what was logged ---------------------------------------------------------------------

// Two weeks at $15 an hour, federal overtime (over 40 a week): 45 hours, then 32. $100 in card tips.
function logged() {
  const s = P.normalize({ rate: 15, schedule: "biweekly", payday: "2026-11-27", coversTo: "2026-11-21", otPlace: "US" });
  const shifts = [];
  let id = 0;
  for (const d of ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13"]) shifts.push({ id: "s" + id++, date: d, start: "08:00", end: "17:00", cardTips: 10 });
  for (const d of ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19"]) shifts.push({ id: "s" + id++, date: d, start: "09:00", end: "17:00", cardTips: 12.5 });
  const p = P.periodPaidOnOrAfter(s, "2026-11-27");
  return S.logged(s, { shifts, checks: {} }, p);
}
const right = {
  periodStart: "2026-11-08", periodEnd: "2026-11-21", payDate: "2026-11-27",
  regHours: 72, regRate: 15, otHours: 5, otRate: 22.5, tips: 100, gross: 1292.5, net: 1050,
};
const texts = (res) => res.findings.map((f) => f.level + ": " + f.text).join("\n");

test("what was logged comes from the pay math", () => {
  const L = logged();
  assert.equal(L.hours, 77);
  assert.equal(L.reg, 72);
  assert.equal(L.ot, 5);
  assert.equal(L.rate, 15);
  assert.equal(L.mult, 1.5);
  assert.equal(L.cardTips, 100);
  assert.equal(L.gross, 1292.5);
});

test("a paystub that matches says so, and still leaves the final word to the paystub and the labor office", () => {
  const res = S.compare(right, logged());
  assert.equal(res.problems, 0, texts(res));
  assert.match(res.text, /^Everything Payday Life could check matches what you logged\./);
  assert.match(res.text, /Hours match: 77 hours\./);
  assert.match(res.text, /Overtime hours match: 5 hours\./);
  assert.match(res.text, /Tips match: \$100\./);
  assert.match(res.text, /Your paystub, your employer or your state's labor office has the final word\.$/);
});

test("overtime paid as regular hours", () => {
  const res = S.compare(Object.assign({}, right, { regHours: 77, otHours: 0, otRate: null, gross: 1255 }), logged());
  assert.equal(res.problems, 2, texts(res));
  assert.match(res.text, /You logged 5 hours of overtime, but the paystub shows none\. Those 5 hours look like they were paid as regular hours, which is about \$37\.50 less\./);
  assert.match(res.text, /overtime rule for you: overtime after 40 a week, at 1\.5 times your pay\./);
  assert.match(res.text, /That's \$37\.50 less\./);
});

test("overtime at the wrong rate", () => {
  const res = S.compare(Object.assign({}, right, { otRate: 15, gross: 1255 }), logged());
  assert.match(res.text, /Overtime was paid at \$15 an hour\. With \$15 regular pay, overtime should be at least \$22\.50 an hour \(time and a half\)\./);
});

test("missing hours, tips that don't match, and a lower hourly pay", () => {
  const res = S.compare(Object.assign({}, right, { regHours: 68, regRate: 14.5, tips: 60, gross: 1198.5 }), logged());
  const t = texts(res);
  assert.match(t, /bad: The paystub pays \$14\.50 an hour\. Payday Life has \$15 an hour/);
  assert.match(t, /bad: The paystub shows 73 hours\. You logged 77 hours\. That's 4 hours missing, worth about \$58 at your regular pay, or more if they were overtime\./);
  assert.match(t, /bad: The paystub shows \$60 in tips\. You logged \$100 in card tips\. That's \$40 less\./);
  assert.match(res.text, /^4 things don't match what you logged\./);
});

test("the wrong paycheck, and a take-home that doesn't match what came, are pointed out gently", () => {
  const L = logged();
  L.received = 1000;
  const res = S.compare(Object.assign({}, right, { periodStart: "2026-11-22", periodEnd: "2026-12-05", payDate: "2026-12-11" }), L);
  assert.match(res.text, /The paystub's pay period \(Nov 22 to Dec 5\) isn't the same as this paycheck in Payday Life \(Nov 8 to Nov 21\)\./);
  assert.match(res.text, /The take-home on the paystub is \$1,050, and you typed in \$1,000 as what came\./);
});

test("no numbers to compare, and never any claim of legal certainty", () => {
  const none = S.compare(S.cleanNumbers({}), logged());
  assert.match(none.text, /There were no numbers from the paystub to compare\./);
  for (const stub of [right, Object.assign({}, right, { otHours: 0, regHours: 77, otRate: null }), Object.assign({}, right, { tips: 0, otRate: 10 })]) {
    const res = S.compare(stub, logged());
    assert.doesNotMatch(res.text, /illegal|against the law|definitely|you are owed|they owe you|guarantee/i);
    assert.match(res.text, /has the final word\.$/);
  }
});

test("only the paystub's fields are kept, as numbers or dates", () => {
  assert.deepEqual(S.cleanNumbers({ regHours: 12, net: -3, gross: "100", periodStart: "2026-11-08", payDate: "soon", photo: "data:image/jpeg;base64,AAAA" }), {
    periodStart: "2026-11-08", periodEnd: null, payDate: null, regHours: 12, regRate: null, otHours: null, otRate: null, tips: null, gross: null, net: null,
  });
});
