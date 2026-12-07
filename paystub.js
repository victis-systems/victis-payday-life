/*
 * Payday Life: the paystub check. Plain functions with no screen code, so the tests can run them in Node and
 * the app can run them on the phone. Nothing here touches the network or storage.
 *
 * The phone reads the paystub photo itself (the reader in lib/ocr/), which gives back plain text. read() finds the
 * useful numbers in that text: the pay period, the pay date, regular and overtime hours and pay per hour, tips,
 * pay before taxes and take-home pay. Reading a photo makes mistakes, so the app shows every number in a box the
 * person can fix before anything is compared.
 *
 * logged() sums up what the person logged for one pay period (with the pay math in pay.js), and compare() puts
 * the two side by side and says, in plain words, what doesn't match: missing hours, overtime paid at the wrong
 * rate, tips that didn't make it onto the check. It only compares numbers. It never says anything is certain:
 * the paystub, the employer or the state's labor office has the final word.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./pay.js"));
  else root.Paystub = factory(root.PayMath);
})(typeof self !== "undefined" ? self : this, function (P) {
  "use strict";

  var FIELDS = ["periodStart", "periodEnd", "payDate", "regHours", "regRate", "otHours", "otRate", "tips", "gross", "net"];
  var FINAL_WORD = "Payday Life only compares numbers. Your paystub, your employer or your state's labor office has the final word.";

  function empty() {
    var o = {};
    FIELDS.forEach(function (k) { o[k] = null; });
    return o;
  }
  function r2(n) { return Math.round(n * 100) / 100; }
  function pad(n) { return (n < 10 ? "0" : "") + n; }

  // ---- Reading numbers out of the text ------------------------------------------------------------------
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };

  // Letters a photo reader often puts in place of digits: O for 0, l, I or | for 1, S for 5.
  function fixDigits(t) { return t.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1").replace(/S/g, "5"); }
  function mostlyDigits(t) {
    var digits = (t.match(/\d/g) || []).length;
    var look = (t.match(/[OoIl|S]/g) || []).length;
    var letters = (t.match(/[A-Za-z]/g) || []).length;
    return digits > 0 && letters <= look && digits >= look;
  }

  // "11/23/2026", "11-23-26", "2026-11-23" (US order first: month, day, year). Returns "YYYY-MM-DD" or null.
  function readDate(tok) {
    var t = tok.replace(/[.,;:)]+$/, "").replace(/^[(]/, "");
    if (!/\d/.test(t) || !/[\/.\-]/.test(t)) return null;
    if (!mostlyDigits(t.replace(/[\/.\-]/g, ""))) return null;
    t = fixDigits(t);
    var m = /^(\d{4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})$/.exec(t), y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else {
      m = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2}|\d{4})$/.exec(t);
      if (!m) return null;
      mo = +m[1]; d = +m[2]; y = +m[3];
      if (mo > 12 && d <= 12) { var x = mo; mo = d; d = x; }
      if (y < 100) y += 2000;
    }
    if (y < 2000 || y > 2099 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var s = y + "-" + pad(mo) + "-" + pad(d);
    return P.isDate(s) && P.parse(s).getDate() === d ? s : null;
  }

  // "1,087.50", "$1087.50", "1.087,50", "(110.00)", "-110.00", "1O87.5O". Returns a number or null.
  function readNumber(tok) {
    var t = tok.replace(/^[:;(]+|[:;,)]+$/g, "");
    var neg = /^-|^\(|-$/.test(tok.trim());
    t = t.replace(/^[-$]+|-$/g, "").replace(/^\$/, "");
    if (!t || !mostlyDigits(t)) return null;
    t = fixDigits(t);
    if (/[^\d.,]/.test(t)) return null;
    var v = null;
    if (/^\d+(\.\d+)?$/.test(t)) v = Number(t);
    else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) v = Number(t.replace(/,/g, ""));
    else if (/^\d+,\d{2}$/.test(t)) v = Number(t.replace(",", "."));
    else if (/^\d{1,3}(\.\d{3})+,\d{2}$/.test(t)) v = Number(t.replace(/\./g, "").replace(",", "."));
    else if (/^\d{1,3}(\.\d{3})+\.\d{2}$/.test(t)) v = Number(t.replace(/\.(?=.*\.)/g, "")); // comma read as a dot
    else if (/^\d{1,3}(,\d{3})*,\d{2}$/.test(t)) v = Number(t.replace(/,(?=.*,)/g, "").replace(",", ".")); // dot read as a comma
    if (v === null || !isFinite(v)) return null;
    return neg ? -v : v;
  }

  // Words on a paystub that say what the numbers after them are. The first pattern that matches a piece of a
  // line wins it, so "Gross wages" is pay before taxes and not regular wages.
  var LABELS = [
    ["net", /\bnet\s*(pay|check|amount|earnings|wages|deposit)?\b|\btake[\s-]?home( pay)?\b|\bamount of (this )?(check|deposit)\b|\bdirect deposit amount\b/],
    ["gross", /\b(total\s+)?gross\s*(pay|earnings|wages|amount)?\b|\btotal (earnings|pay|wages)\b/],
    ["cashTips", /\bcash\s+tips?\b|\btips?\s+(reported|declared)\b|\b(reported|declared)\s+tips?\b/],
    ["tips", /\b(charged|credit card|card|cc|paid|claimed)?\s*tips?(\s+(paid|income|share|out|pool))?\b(?!\s*credit)|\bgratuit(y|ies)\b/],
    ["dt", /\bdouble[\s-]?time( pay| hours| hrs)?\b|\bdbl\b|\bdt\b/],
    ["ot", /\bover[\s-]?time( pay| earnings| hours| hrs)?\b|\bo\/t\b|\bo\.t\.?(?=\s|$)|\bot\b|\btime and a half\b/],
    ["reg", /\bregular( pay| earnings| wages| hours| hrs| rate)?\b|\breg\b\.?|\bhourly( pay| wages)?\b|\bstraight time\b|\bbase (pay|wages)\b|\bwages\b/],
    ["hours", /\btotal (hours|hrs)\b|\b(hours|hrs) worked\b/],
    ["periodStart", /\b(period|pay)\s*(begin(ning|s)?|start(ing|s)?)( date)?\b|\bperiod from\b|\b(start|begin) date\b/],
    ["periodEnd", /\b(period|pay)\s*(end(ing|s)?)( date)?\b|\bend date\b|\bperiod to\b|\bthrough\b|\bthru\b/],
    ["payDate", /\b(pay|check|payment|deposit|advice|issue)\s*date\b|\bdate paid\b|\bpaid on\b/],
    ["period", /\bpay\s*period\b|\bperiod\b|\bwork period\b/],
    // Column headings that hold no number we want. They only matter in a heading row, to keep its columns lined
    // up with the values on the next line.
    ["skip", /\b(total\s+)?(deductions|taxes|withholdings?|ytd|year to date|current|this period|description|rate|hours|hrs|units|amount|other|employee|check (no|number))\b/],
  ];

  function findLabels(low) {
    var taken = [], out = [];
    LABELS.forEach(function (l) {
      var rx = new RegExp(l[1].source, "g"), m;
      while ((m = rx.exec(low))) {
        if (!m[0].trim()) { rx.lastIndex++; continue; }
        var s = m.index + (m[0].length - m[0].replace(/^\s+/, "").length), e = m.index + m[0].length;
        if (taken.some(function (t) { return s < t[1] && e > t[0]; })) continue;
        taken.push([s, e]);
        out.push({ kind: l[0], at: s, end: e });
      }
    });
    return out.sort(function (a, b) { return a.at - b.at; });
  }

  // Puts month-name dates ("Nov 23, 2026", "23 Nov 2026") into the "2026-11-23" form, and tidies spaces a photo
  // reader puts inside numbers ("1, 087.50", "$ 12").
  function tidy(line) {
    return line
      .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/gi, function (all, mo, d, y) {
        return y + "-" + pad(MONTHS[mo.toLowerCase()]) + "-" + pad(+d);
      })
      .replace(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\.?,?\s+(\d{4})\b/gi, function (all, d, mo, y) {
        return y + "-" + pad(MONTHS[mo.toLowerCase()]) + "-" + pad(+d);
      })
      .replace(/(\d)\s*[–—]\s*(\d)/g, "$1 - $2")
      .replace(/(\d{2,4})-(\d{1,2}[\/.]\d)/g, "$1 - $2")
      .replace(/(\d[\/.]\d{2,4})-(\d)/g, "$1 - $2")
      .replace(/(\d)([,.]) ([0-9OoIlS]{3})(?=[.,]|\s|$)/g, "$1$2$3")
      .replace(/\$\s+(\d)/g, "$$$1")
      .replace(/(\d)\s*\/\s*(hr|hour|h)\b/gi, "$1");
  }

  function scanLine(raw) {
    var line = tidy(raw), low = line.toLowerCase();
    // Label words with a digit read in place of a letter ("0vertime", "Regu1ar", "Gro5s") still count.
    // Same length, so positions still line up with the line.
    var words = low.replace(/[0-9]+(?=[a-z]{2})|(?<=[a-z])[0-9]+(?=[a-z]|\b)/g, function (d, at) {
      return /[a-z]/.test(low.charAt(at - 1)) || /[a-z]{2}/.test(low.substr(at + d.length, 2)) ? d.replace(/0/g, "o").replace(/1/g, "l").replace(/5/g, "s") : d;
    });
    var all = findLabels(words), nums = [], dates = [];
    var labels = all.filter(function (l) { return l.kind !== "skip"; });
    var rx = /\S+/g, m;
    while ((m = rx.exec(line))) {
      var tok = m[0];
      var d = readDate(tok);
      if (d) { dates.push({ v: d, at: m.index }); continue; }
      if (all.some(function (l) { return m.index >= l.at && m.index < l.end; })) continue; // part of a label word
      var n = readNumber(tok);
      if (n !== null) nums.push({ v: n, at: m.index });
    }
    return { text: line, low: low, labels: labels, all: all, nums: nums, dates: dates };
  }

  // Finds pay per hour, hours and the amount in one earnings row: two numbers that multiply to a third.
  function earningsRow(values, words, hint, rateFirst) {
    var n = values.filter(function (v) { return v > 0; }).slice(0, 5);
    for (var k = 2; k < n.length; k++) {
      for (var i = 0; i < k; i++) {
        for (var j = i + 1; j < k; j++) {
          var a = n[i], b = n[j], c = n[k];
          if (Math.abs(a * b - c) <= Math.max(0.02, c * 0.005)) {
            var rate, hours;
            if (hint) {
              rate = Math.abs(Math.log(a / hint)) <= Math.abs(Math.log(b / hint)) ? a : b;
            } else rate = rateFirst === false ? b : a;
            hours = rate === a ? b : a;
            if (hours > 400 || rate > 1000) continue;
            return { rate: rate, hours: hours, amount: c };
          }
        }
      }
    }
    if (!n.length) return null;
    var saysHours = /\b(hours|hrs|hour|hr)\b/.test(words);
    if (n.length >= 2 && hint && Math.abs(n[1] / n[0] / hint - 1) < 0.03) return { rate: n[1] / n[0], hours: n[0], amount: n[1] };
    if (saysHours && n[0] <= 400) return { rate: null, hours: n[0], amount: n.length >= 2 && n[1] > n[0] ? n[1] : null };
    return { rate: null, hours: null, amount: n[0] };
  }

  /**
   * Reads the useful numbers from the text of a paystub. `hint` may carry the person's hourly pay and overtime
   * multiplier ({ rate, mult }), which help tell pay per hour from hours. Returns every field in FIELDS (null
   * where nothing was found) and `found`, how many were found.
   */
  function read(text, hint) {
    hint = hint || {};
    var lines = String(text || "").split(/\r?\n/).map(scanLine).filter(function (l) { return l.text.trim(); });
    var out = empty();
    var rows = { reg: [], ot: [], dt: [] };
    var tips = [], cashTips = [], totalHours = null, allDates = [];
    // Which comes first in the earnings table's heading, pay per hour or hours?
    var rateFirst;
    lines.some(function (l) {
      var r = l.low.search(/\brate\b/), h = l.low.search(/\b(hours|hrs|units)\b/);
      if (r >= 0 && h >= 0) { rateFirst = r < h; return true; }
      return false;
    });

    function take(kind, nums, dates, words) {
      var vals = nums.map(function (x) { return x.v; });
      var ds = dates.map(function (x) { return x.v; });
      switch (kind) {
        case "period":
          if (ds[0] && !out.periodStart) out.periodStart = ds[0];
          if (ds[1] && !out.periodEnd) out.periodEnd = ds[1];
          break;
        case "periodStart":
          if (ds[0] && !out.periodStart) out.periodStart = ds[0];
          if (ds[1] && !out.periodEnd) out.periodEnd = ds[1];
          break;
        case "periodEnd": if (ds[0] && !out.periodEnd) out.periodEnd = ds[0]; break;
        case "payDate": if (ds[0] && !out.payDate) out.payDate = ds[0]; break;
        case "net": if (vals.length && out.net === null && vals[0] > 0) out.net = vals[0]; break;
        case "gross": if (vals.length && out.gross === null && vals[0] > 0) out.gross = vals[0]; break;
        case "tips":
        case "cashTips": {
          var pos = vals.filter(function (v) { return v > 0; });
          if (!pos.length) break;
          var row = earningsRow(pos, words, null, rateFirst);
          var amt = row && row.rate ? row.amount : pos[0];
          (kind === "tips" ? tips : cashTips).push(amt);
          break;
        }
        case "reg":
        case "ot":
        case "dt": {
          var mult = kind === "reg" ? 1 : kind === "ot" ? (hint.mult || 1.5) : 2;
          var e = earningsRow(vals, words, hint.rate ? hint.rate * mult : null, rateFirst);
          if (e && (e.hours || e.amount)) rows[kind].push(e);
          break;
        }
        case "hours": if (vals.length && totalHours === null && vals[0] > 0 && vals[0] <= 400) totalHours = vals[0]; break;
      }
    }

    lines.forEach(function (l, i) {
      l.dates.forEach(function (d) { allDates.push(d.v); });
      if (l.labels.length && (l.nums.length || l.dates.length)) {
        // Each number belongs to the last label before it on the line.
        l.labels.forEach(function (lab, k) {
          var until = k + 1 < l.labels.length ? l.labels[k + 1].at : Infinity;
          var inRange = function (x) { return x.at >= lab.end && x.at < until; };
          take(lab.kind, l.nums.filter(inRange), l.dates.filter(inRange), l.low);
        });
        // Numbers before the first label (a column layout like "1,050.68 Net pay") go to that label.
        var first = l.labels[0];
        var before = l.nums.filter(function (x) { return x.at < first.at; });
        var beforeD = l.dates.filter(function (x) { return x.at < first.at; });
        if ((before.length || beforeD.length) && !l.nums.some(function (x) { return x.at >= first.end; }) && !l.dates.some(function (x) { return x.at >= first.end; })) {
          take(first.kind, before, beforeD, l.low);
        }
      } else if (l.labels.length) {
        // A heading row ("Pay date   Period start   Period end") with the values on the next line.
        var next = lines[i + 1];
        if (!next || next.labels.length) return;
        if (l.all.length === 1) { take(l.labels[0].kind, next.nums, next.dates, l.low + " " + next.low); return; }
        var isDate = function (x) { return /period|Date|Start|End/.test(x.kind); };
        var dateLabels = l.all.filter(isDate), valueLabels = l.all.filter(function (x) { return !isDate(x); });
        dateLabels.forEach(function (lab, k) { if (next.dates[k]) take(lab.kind === "period" ? "periodStart" : lab.kind, [], [next.dates[k]], l.low); });
        if (dateLabels.length === 1 && dateLabels[0].kind === "period" && next.dates[1] && !out.periodEnd) out.periodEnd = next.dates[1].v;
        // Values line up with the headings only when there are as many of each.
        if (valueLabels.length && next.nums.length === valueLabels.length) {
          valueLabels.forEach(function (lab, k) { if (lab.kind !== "skip") take(lab.kind, [next.nums[k]], [], l.low); });
        }
      }
    });

    function sumRows(list, kind) {
      if (!list.length) return;
      var h = 0, a = 0, rateOnly = null, anyHours = false, anyAmount = false;
      list.forEach(function (e) {
        if (e.hours) { h += e.hours; anyHours = true; }
        if (e.amount) { a += e.amount; anyAmount = true; }
        if (e.rate && rateOnly === null) rateOnly = e.rate;
      });
      var hoursKey = kind === "reg" ? "regHours" : "otHours", rateKey = kind === "reg" ? "regRate" : "otRate";
      if (anyHours) out[hoursKey] = r2((out[hoursKey] || 0) + h);
      var rate = list.length === 1 ? rateOnly : anyHours && anyAmount && list.every(function (e) { return e.hours && e.amount; }) ? a / h : rateOnly;
      if (rate && out[rateKey] === null) out[rateKey] = Math.round(rate * 10000) / 10000;
    }
    sumRows(rows.reg, "reg");
    // Double time counts as overtime hours here, like Payday Life's own overtime total. Its rate is kept apart.
    sumRows(rows.ot, "ot");
    var dtRate = null, dtHours = 0;
    rows.dt.forEach(function (e) { dtHours += e.hours || 0; if (e.rate && dtRate === null) dtRate = e.rate; });
    if (dtHours) out.otHours = r2((out.otHours || 0) + dtHours);
    if (out.regHours === null && totalHours !== null) out.regHours = r2(Math.max(0, totalHours - (out.otHours || 0)));
    if (tips.length) out.tips = r2(tips.reduce(function (s, v) { return s + v; }, 0));

    // No period on a label: two dates a pay period apart.
    if (!out.periodStart || !out.periodEnd) {
      var u = allDates.filter(function (d, k) { return allDates.indexOf(d) === k; }).sort();
      for (var k = 0; k + 1 < u.length && (!out.periodStart || !out.periodEnd); k++) {
        var gap = P.daysBetween(u[k], u[k + 1]);
        if (gap >= 5 && gap <= 31) { out.periodStart = out.periodStart || u[k]; out.periodEnd = out.periodEnd || u[k + 1]; }
      }
    }
    if (!out.payDate && out.periodEnd) {
      var later = allDates.filter(function (d) { return d > out.periodEnd && P.daysBetween(out.periodEnd, d) <= 21; }).sort();
      if (later.length) out.payDate = later[0];
    }
    ["gross", "net", "tips"].forEach(function (key) { if (out[key] !== null) out[key] = r2(out[key]); });
    var found = FIELDS.filter(function (key) { return out[key] !== null; }).length;
    var res = empty();
    FIELDS.forEach(function (key) { res[key] = out[key]; });
    res.found = found;
    if (dtRate) res.dtRate = dtRate;
    if (cashTips.length) res.cashTips = r2(cashTips.reduce(function (s, v) { return s + v; }, 0));
    return res;
  }

  // ---- What was logged ------------------------------------------------------------------------------------
  /** What the person logged for one pay period, worked out with the pay math in pay.js. */
  function logged(s, data, p) {
    var c = P.paycheck(s, data, p);
    var pays = P.shiftPay(data.shifts, s);
    var regWages = 0;
    (data.shifts || []).forEach(function (sh) {
      var x = pays[sh.id];
      if (x && sh.date >= p.start && sh.date <= p.end) regWages += x.reg * x.rate;
    });
    var rule = P.ruleAt(s, p.end);
    return {
      start: p.start, end: p.end, payday: p.payday, shifts: c.shifts,
      hours: c.hours, reg: c.reg, ot: c.ot, dt: c.dt,
      rate: c.reg > 0 ? regWages / c.reg : s.rate, mult: rule.mult,
      regWages: regWages, otWages: c.wages - regWages, wages: c.wages, extra: c.extra,
      cardTips: c.cardTips, cashTips: c.cashTips, cardTipsOnCheck: !!s.cardTipsOnCheck,
      gross: c.gross, received: c.received, ruleText: P.ruleText(rule),
    };
  }

  // ---- Comparing --------------------------------------------------------------------------------------------
  function hrs(h) {
    var r = Math.round(h * 100) / 100;
    return (r % 1 === 0 ? String(r) : r.toFixed(2).replace(/0$/, "")) + (r === 1 ? " hour" : " hours");
  }
  function day(s) {
    var M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], d = P.parse(s);
    return M[d.getMonth()] + " " + d.getDate();
  }
  function has(v) { return typeof v === "number" && isFinite(v); }

  /**
   * Compares the paystub's numbers (as the person checked them) with what they logged (logged()). Returns
   * { findings: [{ level: "bad" | "note" | "ok", text }], problems, text }, where text is every finding on its
   * own line, ending with the reminder that the paystub, the employer or the labor office has the final word.
   */
  function compare(stub, L) {
    stub = stub || {};
    var f = [];
    var M = P.money;
    function add(level, text) { f.push({ level: level, text: text }); }
    var any = FIELDS.some(function (k) { return stub[k] !== null && stub[k] !== undefined && stub[k] !== ""; });
    if (!any) {
      add("note", "There were no numbers from the paystub to compare.");
      return finish();
    }

    // The right paycheck?
    if (stub.periodStart && stub.periodEnd && (stub.periodStart !== L.start || stub.periodEnd !== L.end)) {
      add("note", "The paystub's pay period (" + day(stub.periodStart) + " to " + day(stub.periodEnd) + ") isn't the same as this paycheck in Payday Life (" +
        day(L.start) + " to " + day(L.end) + "). Check that you picked the right paycheck. If your pay dates are off, change them in Settings.");
    } else if (stub.payDate && Math.abs(P.daysBetween(L.payday, stub.payDate)) > 3) {
      add("note", "The paystub is dated " + day(stub.payDate) + ", and this paycheck in Payday Life is for " + day(L.payday) + ". Check that you picked the right paycheck.");
    }

    var base = has(stub.regRate) ? stub.regRate : L.rate;

    // Pay per hour.
    if (has(stub.regRate) && L.reg > 0 && stub.regRate + 0.005 < L.rate) {
      add("bad", "The paystub pays " + M(stub.regRate) + " an hour. Payday Life has " + M(L.rate) + " an hour for this pay period. Check which one is right.");
    } else if (has(stub.regRate) && L.reg > 0 && stub.regRate > L.rate + 0.005) {
      add("note", "The paystub pays " + M(stub.regRate) + " an hour, more than the " + M(L.rate) + " in Payday Life. If you got a raise, change your pay in Settings.");
    }

    // Hours.
    var stubHours = has(stub.regHours) || has(stub.otHours) ? (stub.regHours || 0) + (stub.otHours || 0) : null;
    if (stubHours !== null) {
      var short = r2(L.hours - stubHours);
      if (short > 0.25) {
        add("bad", "The paystub shows " + hrs(stubHours) + ". You logged " + hrs(L.hours) + ". That's " + hrs(short) + " missing, worth about " + M(short * base) + " at your regular pay, or more if they were overtime.");
      } else if (short < -0.25) {
        add("note", "The paystub shows " + hrs(stubHours) + ", more than the " + hrs(L.hours) + " you logged. Maybe a shift isn't in Payday Life yet.");
      } else {
        add("ok", "Hours match: " + hrs(L.hours) + ".");
      }
    }

    // Overtime hours.
    if (has(stub.otHours) || (has(stub.regHours) && L.ot > 0)) {
      var stubOt = stub.otHours || 0;
      var otShort = r2(L.ot - stubOt);
      if (otShort > 0.25) {
        var lost = otShort * base * (L.mult - 1);
        add("bad", "You logged " + hrs(L.ot) + " of overtime, but the paystub shows " + (stubOt ? "only " + hrs(stubOt) : "none") + ". " +
          (stubHours !== null && Math.abs(L.hours - stubHours) <= 0.25 ? "Those " + hrs(otShort) + " look like they were paid as regular hours, which is about " + M(lost) + " less. " : "") +
          (L.ruleText ? "Payday Life's overtime rule for you: " + L.ruleText.charAt(0).toLowerCase() + L.ruleText.slice(1).replace(/\.?$/, ".") + " You can change it in Settings." : "You can check your overtime rule in Settings."));
      } else if (otShort < -0.25) {
        add("note", "The paystub shows " + hrs(stubOt) + " of overtime, and Payday Life counted " + (L.ot ? hrs(L.ot) : "none") + ". If that's wrong, check your overtime rule in Settings.");
      } else if (L.ot > 0) {
        add("ok", "Overtime hours match: " + hrs(L.ot) + ".");
      }
    }

    // Overtime pay per hour.
    if (has(stub.otRate) && (stub.otHours || L.ot) > 0) {
      var need = base * L.mult;
      if (stub.otRate + 0.01 < need) {
        add("bad", "Overtime was paid at " + M(stub.otRate) + " an hour. With " + M(base) + " regular pay, overtime should be at least " + M(need) +
          " an hour (" + (L.mult === 1.5 ? "time and a half" : L.mult + " times your pay") + ").");
      } else {
        add("ok", "Overtime pay per hour looks right: " + M(stub.otRate) + ".");
      }
    }

    // Tips.
    if (L.cardTipsOnCheck && L.cardTips > 0) {
      if (!has(stub.tips)) {
        add("note", "No tips were found on the paystub. You logged " + M(L.cardTips) + " in card tips. Look for a line like Tips or Charged tips, and type it in if it's there.");
      } else if (stub.tips + 0.5 < L.cardTips) {
        add("bad", "The paystub shows " + M(stub.tips) + " in tips. You logged " + M(L.cardTips) + " in card tips. That's " + M(L.cardTips - stub.tips) + " less.");
      } else if (stub.tips > L.cardTips + 0.5) {
        add("note", "The paystub shows " + M(stub.tips) + " in tips, more than the " + M(L.cardTips) + " in card tips you logged.");
      } else {
        add("ok", "Tips match: " + M(L.cardTips) + ".");
      }
    } else if (has(stub.tips) && stub.tips > 0) {
      add("note", "The paystub shows " + M(stub.tips) + " in tips. " + (L.cardTipsOnCheck ? "You didn't log card tips for this pay period." :
        "In Payday Life your card tips are set to not come on the check, so they weren't counted."));
    }

    // Pay before taxes.
    if (has(stub.gross)) {
      var gap = r2(L.gross - stub.gross);
      if (gap > 1) {
        add("bad", "Before taxes, the paystub says " + M(stub.gross) + ". From what you logged it should be about " + M(L.gross) + ". That's " + M(gap) + " less.");
      } else if (gap < -1) {
        add("note", "Before taxes, the paystub says " + M(stub.gross) + ", more than the " + M(L.gross) + " from what you logged.");
      } else {
        add("ok", "Pay before taxes matches: " + M(L.gross) + ".");
      }
    }

    // Take-home pay.
    if (has(stub.net)) {
      if (has(stub.gross) && stub.net > stub.gross) {
        add("note", "The take-home (" + M(stub.net) + ") is more than the pay before taxes (" + M(stub.gross) + "). One of them may be misread. Check them against your paystub.");
      } else if (L.received != null && Math.abs(stub.net - L.received) > 0.5) {
        add("note", "The take-home on the paystub is " + M(stub.net) + ", and you typed in " + M(L.received) + " as what came.");
      }
    }

    return finish();

    function finish() {
      var problems = f.filter(function (x) { return x.level === "bad"; }).length;
      if (!problems && f.some(function (x) { return x.level === "ok"; })) f.unshift({ level: "ok", text: "Everything Payday Life could check matches what you logged." });
      else if (problems) f.unshift({ level: "bad", text: problems === 1 ? "One thing doesn't match what you logged." : problems + " things don't match what you logged." });
      var text = f.map(function (x) { return x.text; }).concat([FINAL_WORD]).join("\n");
      return { findings: f, problems: problems, text: text };
    }
  }

  /** Keeps only the fields the app stores, as numbers or "YYYY-MM-DD" strings. */
  function cleanNumbers(o) {
    var out = empty();
    o = o || {};
    FIELDS.forEach(function (k) {
      var v = o[k];
      if (/^period|payDate/.test(k)) out[k] = P.isDate(v) ? v : null;
      else out[k] = typeof v === "number" && isFinite(v) && v >= 0 ? v : null;
    });
    return out;
  }

  return { FIELDS: FIELDS, FINAL_WORD: FINAL_WORD, read: read, logged: logged, compare: compare, cleanNumbers: cleanNumbers, readNumber: readNumber, readDate: readDate };
});
