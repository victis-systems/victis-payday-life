/*
 * Payday Life: the pay math. Plain functions with no screen code, so the tests can run them in Node and the
 * app can run them on the phone. Nothing here touches the network or storage.
 *
 * Dates are local calendar days written "YYYY-MM-DD". Times are "HH:MM" on a 24-hour clock. Money is in
 * dollars as plain numbers, rounded to cents only for showing.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PayMath = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // ---- Dates -------------------------------------------------------------------------------------------
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parse(s) {
    var p = String(s).split("-");
    return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0); // noon, so a clock change never moves the day
  }
  function isDate(s) { return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(parse(s).getTime()); }
  function addDays(s, n) { var d = parse(s); d.setDate(d.getDate() + n); return ymd(d); }
  function daysBetween(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); } // b - a
  function lastDayOfMonth(y, m) { return new Date(y, m + 1, 0).getDate(); } // m is 0-11
  function dayOfWeek(s) { return parse(s).getDay(); }
  function today(now) { return ymd(now || new Date()); }

  function money(n) {
    var v = Math.round((Number(n) || 0) * 100) / 100;
    var neg = v < 0;
    var s = Math.abs(v).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    if (s.slice(-3) === ".00") s = s.slice(0, -3);
    return (neg ? "-$" : "$") + s;
  }
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

  // ---- Settings ----------------------------------------------------------------------------------------
  var SCHEDULES = ["weekly", "biweekly", "semimonthly", "monthly"];
  function defaults() {
    return {
      rate: 0,               // dollars an hour
      otMult: 1.5,           // overtime pays this many times the rate
      otWeekly: 40,          // overtime after this many hours in a workweek (0 = no weekly overtime)
      otDaily: 0,            // overtime after this many hours in one day (0 = off; 8 in some states)
      otDouble: 0,           // double time after this many hours in one day (0 = off; 12 in California)
      otPlace: "US",         // where they work: a state code, "US" (federal rules), "OTHER", or "custom" (their own rules)
      otJob: "most",         // the kind of job: most, hospital (8 and 80), farm, none
      weekStart: 0,          // the day the workweek starts, 0 = Sunday
      schedule: "biweekly",  // how often payday comes
      payday: null,          // a known payday ("your next payday")
      coversTo: null,        // the last day of work that payday pays for
      cardTipsOnCheck: true, // card tips come on the paycheck (cash tips are already in the pocket)
      withholdPct: 15,       // taxes and other money taken out, as a percent of gross
      withholdAuto: true,    // learn it from the checks marked as received
      usualHours: null,      // hours a week to plan with; empty = the average of the last 4 weeks
    };
  }
  function normalize(s) {
    var d = defaults(), out = {};
    s = s || {};
    for (var k in d) out[k] = s[k] === undefined ? d[k] : s[k];
    out.rate = Math.max(0, Number(out.rate) || 0);
    out.otMult = Math.max(1, Number(out.otMult) || 1.5);
    out.otWeekly = Math.max(0, Number(out.otWeekly) || 0);
    out.otDaily = Math.max(0, Number(out.otDaily) || 0);
    out.otDouble = Math.max(0, Number(out.otDouble) || 0);
    // Settings saved before the overtime rules existed keep the numbers the person typed.
    if (s.otPlace === undefined && s.otWeekly !== undefined) out.otPlace = "custom";
    if (out.otPlace !== "custom" && out.otPlace !== "US" && out.otPlace !== "OTHER" && !PLACES[out.otPlace]) out.otPlace = "US";
    if (!OT_JOBS[out.otJob]) out.otJob = "most";
    out.weekStart = Math.min(6, Math.max(0, Math.round(Number(out.weekStart) || 0)));
    if (SCHEDULES.indexOf(out.schedule) < 0) out.schedule = "biweekly";
    if (!isDate(out.payday)) out.payday = null;
    if (!isDate(out.coversTo)) out.coversTo = null;
    out.withholdPct = Math.min(60, Math.max(0, Number(out.withholdPct) || 0));
    out.usualHours = out.usualHours === null || out.usualHours === "" || isNaN(Number(out.usualHours)) ? null : Math.max(0, Number(out.usualHours));
    return out;
  }
  function isSetUp(s) { return !!(s && s.rate > 0 && isDate(s.payday) && isDate(s.coversTo) && daysBetween(s.coversTo, s.payday) >= 0); }
  // Days between the last day a check covers and the day it's paid.
  function lag(s) { return Math.max(0, daysBetween(s.coversTo, s.payday)); }

  // ---- Pay periods -------------------------------------------------------------------------------------
  // A period is { start, end, payday }, all dates. Weekly and every-two-weeks periods repeat from the payday
  // the person gave. Twice a month means the 1st-15th and the 16th-last day; monthly means calendar months.
  // In both, the check comes the same number of days after the period ends as the payday they gave.
  function periodLength(s) { return s.schedule === "weekly" ? 7 : 14; }
  function periodContaining(s, date) {
    if (!isSetUp(s)) return null;
    var L = lag(s);
    if (s.schedule === "weekly" || s.schedule === "biweekly") {
      var len = periodLength(s);
      var off = daysBetween(s.coversTo, date); // > 0 means after the known period's end
      var k = Math.ceil(off / len);            // which period, counted from the known one
      var end = addDays(s.coversTo, k * len);
      return { start: addDays(end, -len + 1), end: end, payday: addDays(end, L) };
    }
    var d = parse(date), y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    var start, endDay;
    if (s.schedule === "semimonthly") {
      if (day <= 15) { start = 1; endDay = 15; } else { start = 16; endDay = lastDayOfMonth(y, m); }
    } else { start = 1; endDay = lastDayOfMonth(y, m); }
    var st = y + "-" + pad(m + 1) + "-" + pad(start), en = y + "-" + pad(m + 1) + "-" + pad(endDay);
    return { start: st, end: en, payday: addDays(en, L) };
  }
  function nextPeriod(s, p) { return periodContaining(s, addDays(p.end, 1)); }
  function prevPeriod(s, p) { return periodContaining(s, addDays(p.start, -1)); }
  // The period whose payday is the first one on or after `date`.
  function periodPaidOnOrAfter(s, date) {
    var p = periodContaining(s, addDays(date, -lag(s)));
    if (!p) return null;
    while (p.payday < date) p = nextPeriod(s, p);
    var q = prevPeriod(s, p);
    while (q && q.payday >= date) { p = q; q = prevPeriod(s, p); }
    return p;
  }
  // Every period whose payday falls from `from` to `to`, oldest first.
  function periodsPaidBetween(s, from, to) {
    var out = [], p = periodPaidOnOrAfter(s, from), guard = 0;
    while (p && p.payday <= to && guard++ < 500) { out.push(p); p = nextPeriod(s, p); }
    return out;
  }

  // ---- Overtime rules ----------------------------------------------------------------------------------
  // General overtime rules by where someone works and the kind of job, as best the app knows them. They're
  // a starting point, not legal advice: the person can always set their own rules instead. Federal law
  // (the FLSA) pays 1.5 times after 40 hours in a workweek; a few places also count by the day.
  var PLACES = {
    AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
    DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
    IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
    MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
    NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
    NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
    PR: "Puerto Rico", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
    UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
  };
  var OT_JOBS = {
    most: "Most hourly jobs",
    hospital: "Hospital or nursing home, on an 8 and 80 schedule",
    farm: "Farm work",
    none: "My job doesn't get overtime",
  };
  // Nevada pays daily overtime only to people paid under 1.5 times its minimum wage ($18 an hour from July 1, 2026).
  var NV_DAILY_UNDER = 18;
  // Returns { weekly, daily, double, seventh, fortnight, mult, notes } for a place, a kind of job, an hourly
  // rate and a date (rules that phase in by year use the date).
  function otRule(place, job, rate, date) {
    var r = { weekly: 40, daily: 0, double: 0, seventh: false, fortnight: 0, mult: 1.5, notes: [] };
    var name = PLACES[place];
    var year = isDate(date) ? Number(String(date).slice(0, 4)) : new Date().getFullYear();
    if (job === "none") {
      r.weekly = 0;
      r.notes.push("Some jobs aren't owed overtime, like many salaried managers, some interstate truck drivers and some live-in home care. If you're not sure yours is one, ask your state's labor office.");
      return r;
    }
    if (job === "hospital") {
      r.weekly = 0; r.daily = 8; r.fortnight = 80;
      if (place === "CA") r.double = 12;
      r.notes.push("Only if your hospital or nursing home uses the 8 and 80 schedule (you agreed to it). Otherwise pick Most hourly jobs.");
      return r;
    }
    if (job === "farm") {
      if (place === "CA") { r.daily = 8; r.double = 12; }
      else if (place === "WA") { r.weekly = 40; }
      else if (place === "OR") { r.weekly = year < 2027 ? 48 : 40; }
      else if (place === "NY") { r.weekly = year < 2028 ? 52 : year < 2030 ? 48 : year < 2032 ? 44 : 40; }
      else if (place === "CO") { r.weekly = 48; r.daily = 12; }
      else if (place === "MN") { r.weekly = 48; }
      else {
        r.weekly = 0;
        r.notes.push("Federal law doesn't require overtime for most farm work" + (name ? ", and Payday Life doesn't know of a farm overtime rule in " + name : "") + ". If you're paid overtime anyway, pick Set my own rules.");
        return r;
      }
      if (place === "OR" || place === "NY") r.notes.push(name + " is lowering the farm overtime limit year by year, and Payday Life follows it.");
      return r;
    }
    // Most hourly jobs.
    if (place === "CA") { r.daily = 8; r.double = 12; r.seventh = true; }
    else if (place === "AK") { r.daily = 8; r.notes.push("Alaska's daily overtime is for employers with 4 or more workers."); }
    else if (place === "CO") { r.daily = 12; r.notes.push("Colorado also counts 12 hours in a row across midnight."); }
    else if (place === "NV") {
      if (!(rate > 0) || rate < NV_DAILY_UNDER) r.daily = 8;
      r.notes.push("Nevada pays overtime after 8 hours in a day only if you earn under $" + NV_DAILY_UNDER + " an hour.");
    }
    else if (place === "PR") { r.daily = 8; r.notes.push("Puerto Rico: people hired before January 26, 2017 may be owed double time instead."); }
    else if (place === "OTHER") r.notes.push("Rules outside the US are different. Pick Set my own rules to match your job.");
    return r;
  }
  // The rule that applies on a date: the person's own numbers, or the place's rule.
  function ruleAt(s, date, rate) {
    if (s.otPlace === "custom") {
      return { weekly: s.otWeekly, daily: s.otDaily, double: s.otDouble, seventh: false, fortnight: 0, mult: s.otMult, notes: [] };
    }
    return otRule(s.otPlace, s.otJob, rate == null ? s.rate : rate, date);
  }
  // Puts a rule in plain words, for setup and the paycheck screen.
  function ruleText(r) {
    var parts = [];
    if (r.daily) parts.push(r.daily + " hours a day");
    if (r.weekly) parts.push(r.weekly + " a week");
    if (r.fortnight) parts.push(r.fortnight + " in two weeks");
    if (!parts.length && !r.double) return "No overtime.";
    var t = parts.length ? "Overtime after " + parts.join(" or ") + ", at " + r.mult + " times your pay." : "";
    if (r.double) t += (t ? " " : "") + "Double pay after " + r.double + " hours a day.";
    if (r.seventh) t += " On a 7th day in a row in the same workweek, every hour is overtime, and double after 8.";
    return t;
  }
  // The two-week stretch for the 8 and 80 schedule: the pay period when payday is every two weeks,
  // otherwise pairs of workweeks.
  function fortnightStart(s, date) {
    if (s.schedule === "biweekly" && isSetUp(s)) { var p = periodContaining(s, date); if (p) return p.start; }
    var anchor = workweekStart(s, "2026-01-04"), wk = workweekStart(s, date);
    var idx = Math.floor(daysBetween(anchor, wk) / 7);
    return addDays(anchor, (idx - (((idx % 2) + 2) % 2)) * 7);
  }

  // ---- Shifts ------------------------------------------------------------------------------------------
  function minutesOf(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ""));
    return m ? (+m[1]) * 60 + (+m[2]) : null;
  }
  // Worked minutes in a shift: end minus start (an end before the start means the shift ran past midnight),
  // minus the unpaid break.
  function shiftMinutes(sh) {
    var a = minutesOf(sh.start), b = minutesOf(sh.end);
    if (a === null || b === null) return 0;
    var span = b - a;
    if (span <= 0) span += 1440;
    return Math.max(0, span - Math.max(0, Number(sh.breakMin) || 0));
  }
  function workweekStart(s, date) {
    var back = (dayOfWeek(date) - s.weekStart + 7) % 7;
    return addDays(date, -back);
  }
  // Splits every shift into regular, overtime and double-time hours and works out its pay, using the
  // overtime rule for where the person works (ruleAt). Daily limits count first, then the week (or the two
  // weeks on an 8 and 80 schedule), in the order the shifts were worked. Returns a map from shift id to
  // { hours, reg, ot, dt, rate, mult, wages, cashTips, cardTips, extra }, where ot counts all overtime hours
  // and dt the double-time ones among them.
  function shiftPay(shifts, s) {
    var list = (shifts || []).filter(function (x) { return isDate(x.date); }).slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : (minutesOf(a.start) || 0) - (minutesOf(b.start) || 0);
    });
    var worked = {};
    list.forEach(function (sh) { if (shiftMinutes(sh) > 0) worked[sh.date] = true; });
    function seventhDay(date, wk) {
      if (daysBetween(wk, date) !== 6) return false;
      for (var i = 0; i < 6; i++) if (!worked[addDays(wk, i)]) return false;
      return true;
    }
    var out = {}, weekReg = {}, dayHours = {}, fortReg = {};
    list.forEach(function (sh) {
      var h = shiftMinutes(sh) / 60;
      var rate = Number(sh.rate) > 0 ? Number(sh.rate) : s.rate;
      var r = ruleAt(s, sh.date, rate);
      var wk = workweekStart(s, sh.date);
      var before = dayHours[sh.date] || 0;
      dayHours[sh.date] = before + h;
      var reg = h, ot = 0, dt = 0;
      if (r.seventh && seventhDay(sh.date, wk)) {
        ot = Math.max(0, Math.min(h, 8 - before));
        dt = h - ot;
        reg = 0;
      } else {
        if (r.daily > 0) {
          var over = Math.max(0, h - Math.max(0, r.daily - before));
          ot += over; reg -= over;
        }
        if (r.double > 0) {
          var overD = Math.max(0, h - Math.max(0, r.double - before));
          var fromOt = Math.min(ot, overD);
          ot -= fromOt; reg -= overD - fromOt; dt += overD;
        }
      }
      if (r.weekly > 0) {
        var overW = Math.max(0, reg - Math.max(0, r.weekly - (weekReg[wk] || 0)));
        ot += overW; reg -= overW;
      }
      if (r.fortnight > 0) {
        var fk = fortnightStart(s, sh.date);
        var overF = Math.max(0, reg - Math.max(0, r.fortnight - (fortReg[fk] || 0)));
        ot += overF; reg -= overF;
        fortReg[fk] = (fortReg[fk] || 0) + reg;
      }
      weekReg[wk] = (weekReg[wk] || 0) + reg;
      out[sh.id] = {
        hours: h, reg: reg, ot: ot + dt, dt: dt, rate: rate, mult: r.mult,
        wages: reg * rate + ot * rate * r.mult + dt * rate * 2,
        cashTips: Math.max(0, Number(sh.cashTips) || 0),
        cardTips: Math.max(0, Number(sh.cardTips) || 0),
        extra: Math.max(0, Number(sh.extra) || 0),
      };
    });
    return out;
  }

  // ---- Paychecks ---------------------------------------------------------------------------------------
  // How much of gross pay doesn't reach the person (taxes and the rest). Learned from the checks they
  // marked as received when that's on, otherwise the percent they set.
  function withholding(s, checks, past) {
    if (s.withholdAuto && past && past.length) {
      var seen = past.filter(function (c) { return c.received != null && c.gross > 0; }).slice(-3);
      if (seen.length) {
        var t = 0;
        seen.forEach(function (c) { t += Math.min(0.6, Math.max(0, 1 - c.received / c.gross)); });
        return { pct: Math.round((t / seen.length) * 1000) / 10, learned: seen.length };
      }
    }
    return { pct: s.withholdPct, learned: 0 };
  }
  // Average hours a week over the last 4 workweeks before `date` that have a shift. Empty weeks in between
  // still count, so a quiet week lowers it.
  function usualHours(s, shifts, date) {
    if (s.usualHours != null) return s.usualHours;
    var thisWeek = workweekStart(s, date);
    var from = addDays(thisWeek, -28), total = 0, any = false;
    (shifts || []).forEach(function (sh) {
      if (isDate(sh.date) && sh.date >= from && sh.date < thisWeek) { total += shiftMinutes(sh) / 60; any = true; }
    });
    return any ? Math.round((total / 4) * 10) / 10 : 0;
  }
  // The paycheck for one period, from the shifts logged in it. When the period isn't over yet (`asOf` is on
  // or before its end), `expected` adds the person's usual hours for the days left, at the regular rate.
  function paycheck(s, data, p, asOf) {
    var pays = shiftPay(data.shifts, s);
    var c = { start: p.start, end: p.end, payday: p.payday, shifts: 0, hours: 0, reg: 0, ot: 0, dt: 0, wages: 0, cashTips: 0, cardTips: 0, extra: 0 };
    (data.shifts || []).forEach(function (sh) {
      if (!isDate(sh.date) || sh.date < p.start || sh.date > p.end) return;
      var x = pays[sh.id];
      if (!x) return;
      c.shifts++; c.hours += x.hours; c.reg += x.reg; c.ot += x.ot; c.dt += x.dt; c.wages += x.wages;
      c.cashTips += x.cashTips; c.cardTips += x.cardTips; c.extra += x.extra;
    });
    c.gross = c.wages + c.extra + (s.cardTipsOnCheck ? c.cardTips : 0);
    var rec = (data.checks || {})[p.payday];
    c.received = rec && rec.received != null ? Number(rec.received) : null;
    c.expectedMore = 0;
    if (asOf && asOf <= p.end) {
      var fromDay = asOf < p.start ? p.start : asOf;
      var daysLeft = daysBetween(fromDay, p.end) + 1;
      // Days already worked today are counted once: a shift logged for today means today is done.
      var loggedToday = (data.shifts || []).some(function (sh) { return sh.date === asOf; });
      if (loggedToday && fromDay === asOf) daysLeft -= 1;
      c.expectedMore = Math.max(0, usualHours(s, data.shifts, asOf) * (daysLeft / 7) * s.rate);
    }
    return c;
  }
  function takeHome(gross, pct) { return Math.max(0, gross * (1 - pct / 100)); }

  // Checks for the last `n` paydays before `date` (oldest first), for learning the withholding.
  function pastChecks(s, data, date, n) {
    if (!isSetUp(s)) return [];
    var out = [], p = periodPaidOnOrAfter(s, date), guard = 0;
    p = p && prevPeriod(s, p);
    while (p && out.length < n && guard++ < 60) { out.unshift(paycheck(s, data, p)); p = prevPeriod(s, p); }
    return out;
  }

  // ---- Bills -------------------------------------------------------------------------------------------
  // A bill is { id, name, amount, repeat: monthly | weekly | biweekly | once, day (1-31, monthly), date
  // (the first due date for weekly and every two weeks, the date for once), paid: { "date": true } }.
  function billDates(b, from, to) {
    var out = [];
    if (!(Number(b.amount) >= 0)) return out;
    if (b.repeat === "once") {
      if (isDate(b.date) && b.date >= from && b.date <= to) out.push(b.date);
      return out;
    }
    if (b.repeat === "weekly" || b.repeat === "biweekly") {
      if (!isDate(b.date)) return out;
      var step = b.repeat === "weekly" ? 7 : 14;
      var off = daysBetween(b.date, from);
      var k = Math.max(0, Math.ceil(off / step));
      for (var d = addDays(b.date, k * step), g = 0; d <= to && g < 400; d = addDays(d, step), g++) if (d >= from) out.push(d);
      return out;
    }
    var day = Math.min(31, Math.max(1, Math.round(Number(b.day) || 1)));
    var f = parse(from), y = f.getFullYear(), m = f.getMonth();
    for (var i = 0; i < 400; i++) {
      var dd = Math.min(day, lastDayOfMonth(y, m));
      var ds = y + "-" + pad(m + 1) + "-" + pad(dd);
      if (ds > to) break;
      if (ds >= from) out.push(ds);
      m++; if (m > 11) { m = 0; y++; }
    }
    return out;
  }
  function isPaid(b, date) { return !!(b.paid && b.paid[date]); }

  // ---- The money line ----------------------------------------------------------------------------------
  // Everything coming in and going out from `asOf` for `days` days, in date order, with a running total that
  // starts from the money the person said they have now. On the same day, bills come before the paycheck, so
  // the line never counts on money that might land later that day. Bills that are past due and not marked
  // paid show first, as due today. Returns { start, events, next, verdict }.
  function moneyLine(settings, data, asOf, days) {
    var s = normalize(settings);
    days = days || 42;
    var to = addDays(asOf, days);
    var events = [];
    (data.bills || []).forEach(function (b) {
      // Only dates since the bill was added count (a bill added today isn't late for last month).
      var from = asOf;
      if (isDate(b.since)) from = b.since > addDays(asOf, -62) ? b.since : addDays(asOf, -62);
      billDates(b, from, to).forEach(function (d) {
        if (isPaid(b, d)) return;
        var late = d < asOf;
        events.push({ kind: "bill", date: late ? asOf : d, due: d, late: late, id: b.id, name: b.name || "Bill", amount: -Math.abs(Number(b.amount) || 0) });
      });
    });
    var past = isSetUp(s) ? pastChecks(s, data, asOf, 6) : [];
    var wh = withholding(s, data.checks, past);
    var next = null;
    if (isSetUp(s)) {
      periodsPaidBetween(s, asOf, to).forEach(function (p) {
        var c = paycheck(s, data, p, asOf);
        if (c.received != null) return; // already in the money they have now
        var logged = takeHome(c.gross, wh.pct), more = takeHome(c.expectedMore, wh.pct);
        var ev = { kind: "pay", date: p.payday, period: p, check: c, logged: logged, more: more, amount: logged + more, estimate: c.expectedMore > 0 };
        events.push(ev);
        if (!next) next = ev;
      });
    }
    events.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a.kind !== b.kind) return a.kind === "bill" ? -1 : 1;
      return (a.due || "") < (b.due || "") ? -1 : 1;
    });
    var have = data.moneyNow != null && data.moneyNow !== "" ? Number(data.moneyNow) : null;
    var run = have == null ? 0 : have;
    events.forEach(function (e) { run += e.amount; e.balance = run; });

    var verdict = null;
    if (next) {
      var before = events.filter(function (e) { return e.kind === "bill" && e.date <= next.date; });
      var need = 0;
      before.forEach(function (e) { need -= e.amount; });
      verdict = { payday: next.date, bills: before, need: need, have: have, left: have == null ? null : have - need };
    }
    return { start: have, events: events, next: next, withholding: wh, verdict: verdict, asOf: asOf };
  }

  return {
    pad: pad, ymd: ymd, parse: parse, isDate: isDate, addDays: addDays, daysBetween: daysBetween, today: today,
    dayOfWeek: dayOfWeek, money: money, round2: round2,
    defaults: defaults, normalize: normalize, isSetUp: isSetUp, lag: lag,
    periodContaining: periodContaining, nextPeriod: nextPeriod, prevPeriod: prevPeriod,
    periodPaidOnOrAfter: periodPaidOnOrAfter, periodsPaidBetween: periodsPaidBetween,
    minutesOf: minutesOf, shiftMinutes: shiftMinutes, workweekStart: workweekStart, shiftPay: shiftPay,
    PLACES: PLACES, OT_JOBS: OT_JOBS, otRule: otRule, ruleAt: ruleAt, ruleText: ruleText, fortnightStart: fortnightStart,
    withholding: withholding, usualHours: usualHours, paycheck: paycheck, takeHome: takeHome, pastChecks: pastChecks,
    billDates: billDates, isPaid: isPaid, moneyLine: moneyLine,
  };
});
