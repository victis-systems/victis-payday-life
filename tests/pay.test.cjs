// Tests for pay.js: periods, overtime, paychecks, bills and the money line. Run with `npm test`.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../pay.js");

const base = P.normalize({ rate: 20, schedule: "biweekly", payday: "2026-12-11", coversTo: "2026-12-05" });

test("biweekly periods repeat from the payday given", () => {
  const p = P.periodContaining(base, "2026-12-05");
  assert.deepEqual(p, { start: "2026-11-22", end: "2026-12-05", payday: "2026-12-11" });
  const n = P.nextPeriod(base, p);
  assert.deepEqual(n, { start: "2026-12-06", end: "2026-12-19", payday: "2026-12-25" });
  assert.deepEqual(P.prevPeriod(base, p), { start: "2026-11-08", end: "2026-11-21", payday: "2026-11-27" });
  assert.equal(P.periodPaidOnOrAfter(base, "2026-12-11").payday, "2026-12-11");
  assert.equal(P.periodPaidOnOrAfter(base, "2026-12-12").payday, "2026-12-25");
  assert.equal(P.periodsPaidBetween(base, "2026-12-01", "2026-12-31").length, 2);
});

test("twice a month and monthly use month halves and months", () => {
  const s = P.normalize({ rate: 15, schedule: "semimonthly", payday: "2026-12-20", coversTo: "2026-12-15" });
  assert.deepEqual(P.periodContaining(s, "2026-12-20"), { start: "2026-12-16", end: "2026-12-31", payday: "2027-01-05" });
  assert.deepEqual(P.periodContaining(s, "2027-02-03"), { start: "2027-02-01", end: "2027-02-15", payday: "2027-02-20" });
  const m = P.normalize({ rate: 15, schedule: "monthly", payday: "2026-12-03", coversTo: "2026-11-30" });
  assert.deepEqual(P.periodContaining(m, "2027-02-10"), { start: "2027-02-01", end: "2027-02-28", payday: "2027-03-03" });
});

test("shift minutes handle breaks and midnight", () => {
  assert.equal(P.shiftMinutes({ start: "09:00", end: "17:30", breakMin: 30 }), 480);
  assert.equal(P.shiftMinutes({ start: "22:00", end: "06:00", breakMin: 0 }), 480);
  assert.equal(P.shiftMinutes({ start: "09:00", end: "09:00" }), 1440);
  assert.equal(P.shiftMinutes({ start: "x", end: "09:00" }), 0);
});

test("weekly overtime after 40 hours, in the order worked", () => {
  const shifts = [];
  // Sunday 2026-11-29 to Friday 2026-12-04: six 8-hour days = 48 hours in one workweek.
  for (let i = 0; i < 6; i++) shifts.push({ id: "s" + i, date: P.addDays("2026-11-29", i), start: "08:00", end: "16:00" });
  const pay = P.shiftPay(shifts, base);
  assert.equal(pay.s4.ot, 0);
  assert.equal(pay.s5.ot, 8);
  const total = Object.values(pay).reduce((t, x) => t + x.wages, 0);
  assert.equal(total, 40 * 20 + 8 * 30);
});

test("daily overtime when it's on", () => {
  const s = P.normalize({ ...base, otPlace: "custom", otDaily: 8 });
  const pay = P.shiftPay([{ id: "a", date: "2026-12-01", start: "08:00", end: "20:00" }], s);
  assert.equal(pay.a.reg, 8);
  assert.equal(pay.a.ot, 4);
});

test("a paycheck adds wages, extra pay and card tips, not cash tips", () => {
  const data = { shifts: [
    { id: "a", date: "2026-12-01", start: "10:00", end: "18:00", breakMin: 30, cardTips: 40, cashTips: 25, extra: 10 },
    { id: "b", date: "2026-12-07", start: "10:00", end: "14:00" }, // next period
  ], checks: {} };
  const p = P.periodContaining(base, "2026-12-01");
  const c = P.paycheck(base, data, p);
  assert.equal(c.shifts, 1);
  assert.equal(c.hours, 7.5);
  assert.equal(c.gross, 7.5 * 20 + 10 + 40);
  assert.equal(c.cashTips, 25);
  const noCard = P.paycheck(P.normalize({ ...base, cardTipsOnCheck: false }), data, p);
  assert.equal(noCard.gross, 7.5 * 20 + 10);
});

test("a shift's own rate wins over the usual rate", () => {
  const pay = P.shiftPay([{ id: "a", date: "2026-12-01", start: "10:00", end: "12:00", rate: 30 }], base);
  assert.equal(pay.a.wages, 60);
});

test("monthly bills land on the right day, and short months use the last day", () => {
  assert.deepEqual(P.billDates({ amount: 900, repeat: "monthly", day: 31 }, "2027-01-15", "2027-03-31"), ["2027-01-31", "2027-02-28", "2027-03-31"]);
  assert.deepEqual(P.billDates({ amount: 50, repeat: "biweekly", date: "2026-12-04" }, "2026-12-10", "2027-01-05"), ["2026-12-18", "2027-01-01"]);
  assert.deepEqual(P.billDates({ amount: 50, repeat: "once", date: "2026-12-20" }, "2026-12-10", "2027-01-05"), ["2026-12-20"]);
});

test("the money line says whether bills before payday are covered", () => {
  const data = {
    shifts: [{ id: "a", date: "2026-12-01", start: "09:00", end: "17:00" }],
    bills: [
      { id: "rent", name: "Rent", amount: 800, repeat: "monthly", day: 10, paid: {} },
      { id: "phone", name: "Phone", amount: 40, repeat: "monthly", day: 11, paid: {} },
      { id: "car", name: "Car", amount: 200, repeat: "monthly", day: 12, paid: {} },
    ],
    checks: {}, moneyNow: 700,
  };
  const line = P.moneyLine({ ...base, withholdPct: 10 }, data, "2026-12-04", 21);
  assert.equal(line.next.date, "2026-12-11");
  // Rent (10th) and phone (11th, same day as payday, so it counts before the check). Car is after.
  assert.deepEqual(line.verdict.bills.map((e) => e.name), ["Rent", "Phone"]);
  assert.equal(line.verdict.need, 840);
  assert.equal(line.verdict.left, -140);
  // The paycheck: 8 hours at $20 less 10%, plus the usual hours for the 2 days left (Dec 4 and 5).
  assert.equal(Math.round(line.next.logged), 144);
  // Marking rent paid takes it off the line.
  data.bills[0].paid["2026-12-10"] = true;
  assert.equal(P.moneyLine({ ...base }, data, "2026-12-04", 21).verdict.need, 40);
});

test("past-due bills show first, as due today", () => {
  const data = { shifts: [], bills: [{ id: "x", name: "Power", amount: 90, repeat: "monthly", day: 1, since: "2026-11-20", paid: {} }], checks: {}, moneyNow: 100 };
  const line = P.moneyLine(base, data, "2026-12-04", 10);
  assert.equal(line.events[0].late, true);
  assert.equal(line.events[0].date, "2026-12-04");
  assert.equal(line.events[0].due, "2026-12-01");
});

test("withholding is learned from checks marked received", () => {
  const data = { shifts: [{ id: "a", date: "2026-11-18", start: "09:00", end: "19:00" }], checks: { "2026-11-27": { received: 160 } } };
  const past = P.pastChecks(base, data, "2026-12-04", 3);
  const wh = P.withholding(base, data.checks, past);
  assert.equal(wh.learned, 1);
  assert.equal(wh.pct, 20); // $200 gross, $160 received
  assert.equal(P.withholding({ ...base, withholdAuto: false }, data.checks, past).pct, 15);
});

test("usual hours average the last 4 workweeks", () => {
  const shifts = [
    { id: "a", date: "2026-11-24", start: "09:00", end: "17:00" },
    { id: "b", date: "2026-11-17", start: "09:00", end: "17:00" },
  ];
  assert.equal(P.usualHours(base, shifts, "2026-12-04"), 4);
  assert.equal(P.usualHours({ ...base, usualHours: 30 }, shifts, "2026-12-04"), 30);
});

test("money shows cents only when there are some", () => {
  assert.equal(P.money(1234), "$1,234");
  assert.equal(P.money(12.5), "$12.50");
  assert.equal(P.money(-40), "-$40");
});

// ---- Overtime rules by place and job ----
const day = (id, date, start, end) => ({ id, date, start, end });

test("settings saved before the overtime rules keep the person's own numbers", () => {
  const old = P.normalize({ rate: 20, otWeekly: 45, otDaily: 0, otMult: 1.5 });
  assert.equal(old.otPlace, "custom");
  const pay = P.shiftPay(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"].map((d, i) => day("s" + i, d, "08:00", "18:00")), old);
  const ot = Object.values(pay).reduce((t, x) => t + x.ot, 0);
  assert.equal(ot, 5, "50 hours with overtime after 45");
  assert.equal(P.normalize({ rate: 20 }).otPlace, "US", "new setups start on the federal rule");
});

test("federal rule: overtime after 40 a week, not by the day", () => {
  const s = P.normalize({ ...base, otPlace: "TX" });
  const pay = P.shiftPay([day("a", "2026-12-01", "06:00", "20:00")], s);
  assert.equal(pay.a.ot, 0, "a 14-hour day alone is no overtime in Texas");
  const week = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"].map((d, i) => day("w" + i, d, "08:00", "18:00"));
  const p2 = P.shiftPay(week, s);
  assert.equal(Object.values(p2).reduce((t, x) => t + x.ot, 0), 10);
  assert.equal(p2.w4.wages, 10 * 20 * 1.5, "the last 10 hours pay time and a half");
});

test("California: daily overtime after 8, double after 12, and the 7th day in a row", () => {
  const s = P.normalize({ ...base, otPlace: "CA" });
  const pay = P.shiftPay([day("a", "2026-12-01", "06:00", "20:00")], s); // 14 hours
  assert.equal(pay.a.reg, 8);
  assert.equal(pay.a.ot, 6);
  assert.equal(pay.a.dt, 2);
  assert.equal(pay.a.wages, 8 * 20 + 4 * 30 + 2 * 40);
  // Workweek starts Sunday: 7 days in a row, 6 hours each; the 7th day is all overtime.
  const week = [0, 1, 2, 3, 4, 5, 6].map((i) => day("d" + i, P.addDays("2026-11-29", i), "09:00", "15:00"));
  const pw = P.shiftPay(week, s);
  assert.equal(pw.d6.reg, 0);
  assert.equal(pw.d6.ot, 6);
  assert.equal(pw.d5.ot, 0, "36 hours by Friday is still under 40");
});

test("Nevada daily overtime depends on the hourly pay", () => {
  const low = P.normalize({ ...base, rate: 15, otPlace: "NV" }), high = P.normalize({ ...base, rate: 25, otPlace: "NV" });
  assert.equal(P.shiftPay([day("a", "2026-12-01", "08:00", "18:00")], low).a.ot, 2);
  assert.equal(P.shiftPay([day("a", "2026-12-01", "08:00", "18:00")], high).a.ot, 0);
});

test("hospital 8 and 80: overtime after 8 a day or 80 in two weeks, not 40 a week", () => {
  const s = P.normalize({ ...base, otPlace: "OH", otJob: "hospital" });
  const days = [];
  for (let i = 0; i < 5; i++) days.push(day("x" + i, P.addDays("2026-11-22", i + 1), "07:00", "17:00")); // 5 x 10 h in one week
  const pay = P.shiftPay(days, s);
  assert.equal(Object.values(pay).reduce((t, x) => t + x.ot, 0), 10, "2 daily overtime hours on each of 5 days");
});

test("farm work follows the state, and none federally", () => {
  assert.equal(P.otRule("TX", "farm", 15, "2026-12-01").weekly, 0);
  assert.equal(P.otRule("NY", "farm", 15, "2026-12-01").weekly, 52);
  assert.equal(P.otRule("NY", "farm", 15, "2028-02-01").weekly, 48);
  assert.equal(P.otRule("OR", "farm", 15, "2026-12-01").weekly, 48);
  assert.equal(P.otRule("OR", "farm", 15, "2027-01-04").weekly, 40);
  assert.equal(P.otRule("WA", "farm", 15, "2026-12-01").weekly, 40);
  const ca = P.otRule("CA", "farm", 15, "2026-12-01");
  assert.equal(ca.daily, 8); assert.equal(ca.double, 12);
  assert.equal(P.otRule("CA", "none", 15, "2026-12-01").weekly, 0);
  assert.match(P.ruleText(P.otRule("CA", "most", 20)), /8 hours a day or 40 a week/);
});
