/* K-1 review: parsing + checks. Pure functions, no DOM. */
(function (root) {
'use strict';
var VAL = /^\(?\d[\d,]*(\.\d+)?\)?$/;
function toNum(s) {
  s = String(s).trim();
  var neg = /^\(.*\)$/.test(s) || /^-/.test(s);
  var n = parseFloat(s.replace(/[(),\-\s$]/g, ''));
  if (isNaN(n)) return null;
  return neg ? -n : n;
}
function fmt(v) {
  if (v === null || v === undefined || isNaN(v)) return '–';
  if (v === 0) return '0';
  var s = Math.abs(Math.round(v)).toLocaleString('en-US');
  return v < 0 ? '(' + s + ')' : s;
}
function nearestAbove(anchors, y, tol) {
  var best = null;
  anchors.forEach(function (a) { if (a.y <= y + tol && (!best || a.y > best.y)) best = a; });
  return best;
}
function firstNumAfter(text, label) {
  var i = text.indexOf(label);
  if (i < 0) return null;
  var m = text.slice(i + label.length).match(/\n\s*(\(?\d[\d,]*\)?)\s*(?:\n|$)/);
  return m ? toNum(m[1]) : null;
}

/* pages: [{items:[{s,x,y}], text}] with x,y normalized 0..1 (y from top, baseline) */
function parseK1(pages) {
  var r = { pages: pages.length, boxes: {}, J: {}, L: {}, liab: {}, stmt: {}, k3: {} };
  var p1 = pages[0].items;
  var foot = p1.filter(function (i) { return i.y > 0.955; }).map(function (i) { return i.s; }).join(' ');
  var m = foot.match(/Partner\s*#\s*(\d+)/);
  r.partnerNo = m ? +m[1] : null;
  var eins = p1.filter(function (i) { return /^\d{2}-\d{7}$/.test(i.s) && i.y > 0.19 && i.y < 0.25; });
  r.ein = eins.length ? eins[0].s : '';
  var tins = p1.filter(function (i) { return /^\d{2}-\d{7}$/.test(i.s) && i.y > 0.33 && i.y < 0.40; });
  r.tin = tins.length ? tins[0].s : '';
  var nm = p1.filter(function (i) { return i.x > 0.09 && i.x < 0.52 && i.y > 0.379 && i.y < 0.432 && !/^Name, address|General partner|member|Limited partner/.test(i.s); })
    .sort(function (a, b) { return a.y - b.y || a.x - b.x; });
  r.name = nm.map(function (i) { return i.s.trim(); }).join(' ').replace(/\s+/g, ' ');
  r.isSummary = /SUMMARY PARTNER/i.test(r.name);
  var et = p1.filter(function (i) { return i.x > 0.26 && i.x < 0.5 && i.y > 0.505 && i.y < 0.525 && !/What type|^\.+$/.test(i.s); });
  r.entityType = et.map(function (i) { return i.s.trim(); }).join(' ');

  // Checkbox marks (X drawn as two crossing lines), found by the reader from the page graphics
  var mk = pages[0].marks;
  function hasMark(x, y, tol) { return (mk || []).some(function (m) { return Math.abs(m.x - x) <= (tol || 0.02) && Math.abs(m.y - y) <= (tol || 0.012); }); }
  r.marks = mk ? { gp: hasMark(0.101, 0.432), lp: hasMark(0.301, 0.432), dom: hasMark(0.101, 0.463), foreign: hasMark(0.301, 0.463),
    final: hasMark(0.532, 0.054, 0.015), amended: hasMark(0.661, 0.054, 0.015), box16: hasMark(0.9245, 0.233) } : null;
  // IRS center, fund address and partner address lines
  var im = p1.filter(function (i) { return i.x > 0.2 && i.x < 0.5 && i.y > 0.292 && i.y < 0.308 && !/IRS center/.test(i.s); });
  r.irs = im.length ? im[0].s.trim() : '';
  function rows(arr) {
    var rr = [];
    arr.sort(function (a, b) { return a.y - b.y || a.x - b.x; }).forEach(function (i) {
      var last = rr[rr.length - 1];
      if (last && Math.abs(last.y - i.y) < 0.006) last.t += ' ' + i.s.trim(); else rr.push({ y: i.y, t: i.s.trim() });
    });
    return rr.map(function (x) { return x.t.replace(/\s+/g, ' '); }).filter(Boolean);
  }
  var fa = rows(p1.filter(function (i) { return i.x > 0.09 && i.x < 0.5 && i.y > 0.245 && i.y < 0.292 && !/^B\b|Partnership’s name|Partnership's name/.test(i.s); }));
  r.fundAddr = fa.join(', ');
  var al = rows(p1.filter(function (i) { return i.x > 0.09 && i.x < 0.52 && i.y > 0.379 && i.y < 0.432 && !/^Name, address|General partner|member|Limited partner/.test(i.s); }));
  r.lines = al;
  var last = al[al.length - 1] || '', usm = last.match(/\b([A-Z]{2})\s+(\d{3,9})(-\d{4})?\s*$/);
  var fgn = /\b(CANADA|SINGAPORE|CAYMAN|GUERNSEY|JERSEY|BERMUDA|LUXEMBOURG|IRELAND|KINGDOM|GERMANY|FRANCE|JAPAN|CHINA|HONG KONG|AUSTRALIA|SWITZERLAND|NETHERLANDS|BAHAMAS|BRITISH VIRGIN|ISLANDS|ABU DHABI|EMIRATES|KOREA|INDIA|ISRAEL|NORWAY|SWEDEN|DENMARK|FINLAND|SPAIN|ITALY|MEXICO|BRAZIL|QATAR|KUWAIT|SAUDI)\b/i.test(last) && !usm;
  r.addr = al.length ? { line: last, us: !!usm, state: usm ? usm[1] : '', zip: usm ? usm[2] + (usm[3] || '').replace('-', '') : '', foreign: fgn || (!usm && /UNITED STATES|\bUSA\b/i.test(last) === false && /[A-Z]{3,}\s*$/.test(last) && !/\d$/.test(last)) } : null;

  // Part III amounts, assigned to the nearest box number or code above
  var mid = [], right = [];
  p1.forEach(function (i) {
    if (i.y < 0.07 || i.y > 0.76) return;
    var s = i.s.trim();
    if (i.x < 0.54 && i.x > 0.50) {
      if (/^\d{1,2}[a-c]?$/.test(s)) mid.push({ kind: 'box', s: s, y: i.y });
      else if (s && /^[A-Z]{0,2}\*?$/.test(s)) mid.push({ kind: 'code', s: s.replace('*', ''), y: i.y });
    } else if (i.x >= 0.735 && i.x < 0.77) {
      if (/^\d{1,2}[a-c]?$/.test(s)) right.push({ kind: 'box', s: s, y: i.y });
      else if (/^[A-Z]{1,2}\*?$/.test(s)) right.push({ kind: 'code', s: s.replace('*', ''), y: i.y });
    }
  });
  function key(anchors, v) {
    var a = nearestAbove(anchors, v.y, 0.004);
    if (!a) return null;
    if (a.kind === 'box') return a.s;
    var b = nearestAbove(anchors.filter(function (z) { return z.kind === 'box'; }), a.y, 0.004);
    return (b ? b.s : '?') + (a.s ? ':' + a.s : '');
  }
  p1.forEach(function (i) {
    var s = i.s.trim();
    if (i.y < 0.07 || i.y > 0.76 || !VAL.test(s) || /^\d{1,3}\.\d{6}$/.test(s)) return;
    var anchors = null;
    if (i.x >= 0.55 && i.x < 0.735) anchors = mid; else if (i.x >= 0.78) anchors = right;
    if (!anchors) return;
    var k = key(anchors, i);
    if (k) r.boxes[k] = (r.boxes[k] || 0) + toNum(s);
  });
  // Item J
  var js = p1.filter(function (i) { return /^\d{1,3}\.\d{6}$/.test(i.s.trim()); }).sort(function (a, b) { return a.y - b.y || a.x - b.x; });
  var rows = [];
  js.forEach(function (i) {
    var row = rows.filter(function (q) { return Math.abs(q.y - i.y) < 0.006; })[0];
    if (!row) { row = { y: i.y, v: [] }; rows.push(row); }
    row.v.push({ x: i.x, n: parseFloat(i.s) });
  });
  ['profit', 'loss', 'capital'].forEach(function (k, idx) {
    var row = rows[idx]; if (!row) return;
    row.v.sort(function (a, b) { return a.x - b.x; });
    r.J[k] = { beg: row.v[0] ? row.v[0].n : null, end: row.v[1] ? row.v[1].n : null };
  });
  // Item L
  var lab = [];
  var LAB = [['beg', /^Beginning capital account/], ['contrib', /^Capital contributed/], ['ni', /^Current year net income/], ['other', /^Other increase/], ['dist', /^Withdrawals and distributions/], ['end', /^Ending capital account/]];
  p1.forEach(function (i) { if (i.x < 0.3 && i.y > 0.77) LAB.forEach(function (L) { if (L[1].test(i.s.trim())) lab.push({ k: L[0], y: i.y }); }); });
  p1.forEach(function (i) {
    var s = i.s.trim();
    if (i.x < 0.3 || i.x > 0.52 || i.y < 0.78 || i.y > 0.9 || !VAL.test(s)) return;
    var a = nearestAbove(lab, i.y, 0.006);
    if (a) r.L[a.k] = (r.L[a.k] || 0) + toNum(s);
  });
  // K1 liabilities
  var la = [];
  p1.forEach(function (i) {
    var s = i.s.trim();
    if (i.x < 0.2 && i.y > 0.64 && i.y < 0.76) {
      if (/^Nonrecourse/.test(s)) la.push({ k: 'nonrecourse', y: i.y });
      else if (/^financing/.test(s)) la.push({ k: 'qnr', y: i.y });
      else if (/^Recourse/.test(s)) la.push({ k: 'recourse', y: i.y });
    }
  });
  p1.forEach(function (i) {
    var s = i.s.trim();
    if (i.x < 0.22 || i.x > 0.5 || i.y < 0.66 || i.y > 0.76 || !VAL.test(s)) return;
    var a = nearestAbove(la, i.y, 0.006);
    if (a) { var o = r.liab[a.k] || (r.liab[a.k] = {}); if (i.x < 0.35) o.beg = toNum(s); else o.end = toNum(s); }
  });
  // Statements and K-3
  var st = [], k3 = [];
  pages.slice(1).forEach(function (p) {
    if (/Schedule K-3 \(Form 1065\)/.test(p.text)) k3.push(p.text);
    else st.push(p.text);
  });
  var stext = st.join('\n');
  r.k3.pages = k3.length;
  r.k3.text = k3.join('\n');
  r.stmt.ubti = {
    b5: firstNumAfter(stext, 'BOX 5 - INTEREST INCOME'),
    b13h: firstNumAfter(stext, 'BOX 13H - INVESTMENT INTEREST EXPENSE'),
    b13ae: firstNumAfter(stext, 'BOX 13AE - DEDUCTIONS - PORTFOLIO INCOME'),
    total: firstNumAfter(stext, 'TOTAL INCOME (LOSS)')
  };
  r.stmt.totals = {
    b5: firstNumAfter(stext, 'TOTAL LINE 5 INTEREST INCOME'),
    b11: firstNumAfter(stext, 'TOTAL LINE 11A OTHER PORTFOLIO INCOME (LOSS)'),
    b13h: firstNumAfter(stext, 'TOTAL LINE 13H INVESTMENT INTEREST EXPENSE'),
    b13ae: firstNumAfter(stext, 'TOTAL LINE 13AE DEDUCTIONS-PORTFOLIO INCOME'),
    ni: firstNumAfter(stext, 'TOTAL TAXABLE INCOME (LOSS) PER SCHEDULE K-1')
  };
  var all = stext.toUpperCase();
  r.stmt.present = {
    V: /BOX 20, CODE V/.test(all), Y: /BOX 20, CODE Y/.test(all), Z: /BOX 20, CODE Z/.test(all), AJ: /BOX 20, CODE AJ/.test(all),
    AW: /BOX 20, CODE AW/.test(all), AX: /CAMT INFORMATION/.test(all), ZZ: /BOX 20, CODE ZZ/.test(all)
  };
  var idx = pages.length > 1 ? pages[1].text.toUpperCase() : '';
  r.stmt.indexed = {
    V: /UNRELATED BUSINESS TAXABLE/.test(idx), Y: /NET INVESTMENT INCOME/.test(idx), Z: /SECTION 199A/.test(idx),
    AJ: /EXCESS BUSINESS LOSS/.test(idx), AW: /REPORTABLE TRANSACTIONS/.test(idx), AX: /CAMT|CORPORATE ALTERNATIVE/.test(idx), ZZ: /\bOTHER\b/.test(idx)
  };
  return r;
}

/* ---------- workbook ---------- */
/* sheets: { name: [[cell,...],...] } rows as arrays (0-based), cached values */
function colOf(rows, rowIdx, test) {
  var row = rows[rowIdx] || [], out = [];
  for (var c = 0; c < row.length; c++) if (row[c] !== undefined && row[c] !== null && test(String(row[c]), c)) out.push(c);
  return out;
}
function nv(v) { return typeof v === 'number' ? v : (v === '' || v == null ? 0 : (isNaN(parseFloat(v)) ? 0 : parseFloat(v))); }

/* Alloc_Sht: per-partner tax allocation workpaper. Same figures as A100 plus Final and GP/LP flags. */
function parseAlloc(S) {
  if (!S) return null;
  var codeR = -1, lineR = -1, boxR = -1, ptrR = -1, totR = -1;
  for (var i = 0; i < Math.min(S.length, 40); i++) {
    var r = S[i] || [];
    if (codeR < 0 && String(r[15]).trim() === 'Code') codeR = i;
    if (lineR < 0 && String(r[15]).trim() === 'Line Item') lineR = i;
    if (ptrR < 0 && String(r[0]).trim() === 'Ptr#') ptrR = i;
    if (totR < 0 && String(r[6]).trim() === 'K-1 Total') totR = i;
    if (boxR < 0 && r.some(function (c) { return String(c).trim() === 'Box 13H'; })) boxR = i;
  }
  if (codeR < 0 || lineR < 0 || ptrR < 0) return null;
  var code = S[codeR] || [], line = S[lineR] || [], box = boxR >= 0 ? S[boxR] : [];
  function cols(re, srcRow, codeRe) {
    var o = [];
    (srcRow || []).forEach(function (v, c) { if (c >= 15 && re.test(String(v).trim()) && (!codeRe || codeRe.test(String(code[c]).trim()))) o.push(c); });
    return o;
  }
  var TD = /^Taxable_Inc_Detail/;
  var c = {
    b5: cols(/^5 Interest income/, line, TD)[0], b11: cols(/^11A Other portfolio/, line, TD)[0], b13h: cols(/^13H Investment interest/, line, TD)[0],
    b13ae: cols(/^13AE Deductions-portfolio/, line, TD), a20: cols(/^20A Investment income/, line)[0],
    txC: cols(/^Line 2[ab] - Capital contributed/, line, /^Tax_Cont$/), txD: cols(/^Line 6[ab] - Distributions/, line, /^Tax_Dist$/),
    beg: cols(/^Tax_Cap_Open$/, code)[0], end: cols(/^Tax_Cap_End$/, code)[0], book: cols(/^BK_Cap_End$/, code)[0],
    ni: cols(/^Line 3 - Net income/, line, /^Taxable_Inc_Total$/)[0],
    pb: cols(/^Opening%/, line)[0], pe: cols(/^Ending%/, line)[0],
    liabEnd: cols(/^Liabilities - Recourse$/, line)[0], liabBeg: cols(/^Liabilities - Recourse - open$/, line)[0],
    u5: cols(/^Box 5$/, box)[0], u13h: cols(/^Box 13H$/, box)[0], u13ae: cols(/^Box 13AE$/, box)[0]
  };
  if (c.b5 === undefined || c.ni === undefined || c.beg === undefined || c.end === undefined || !c.b13ae.length) return null;
  function rec(row) {
    var b2 = c.b13ae[c.b13ae.length - 1];
    return {
      name: String(row[6] || ''), final: String(row[1] || '').trim().toUpperCase(), role: String(row[2] || '').trim().toUpperCase(), key: String(row[3] || ''),
      b5: nv(row[c.b5]), b11: nv(row[c.b11]), b13h: -nv(row[c.b13h]), b13ae: -c.b13ae.reduce(function (s, k) { return s + nv(row[k]); }, 0),
      a20: nv(row[c.a20]), u5: nv(row[c.u5]), u13h: -nv(row[c.u13h]), u13ae: -nv(row[c.u13ae]),
      beg: nv(row[c.beg]), ni: nv(row[c.ni]), end: nv(row[c.end]), book: nv(row[c.book]),
      txC: c.txC.length ? c.txC.reduce(function (t, k) { return t + nv(row[k]); }, 0) : null, txD: c.txD.length ? c.txD.reduce(function (t, k) { return t + nv(row[k]); }, 0) : null,
      pb: nv(row[c.pb]) * 100, pe: nv(row[c.pe]) * 100, liabBeg: nv(row[c.liabBeg]), liabEnd: nv(row[c.liabEnd]), j: Math.abs(nv(row[b2]))
    };
  }
  var res = { rows: {}, total: null, cols: c };
  for (var r2 = ptrR + 1; r2 < S.length; r2++) {
    var row = S[r2] || [];
    if (typeof row[0] !== 'number') break;
    if (String(row[6]).trim() || nv(row[c.beg]) || nv(row[c.ni])) res.rows[row[0]] = rec(row);
  }
  if (totR >= 0) res.total = rec(S[totR]);
  return Object.keys(res.rows).length && res.total ? res : null;
}

function parseWorkbook(sheets) {
  var w = { notes: [], a100: { rows: {}, total: null }, commit: {}, pyEnd: {}, pyTin: {}, m1: {}, fx: null, allocVals: {}, audit: {} };
  var AL = parseAlloc(sheets['Alloc_Sht']);
  if (AL) { w.a100 = AL; w.src = 'Alloc_Sht'; }
  else { w.src = 'A100'; if (sheets['Alloc_Sht']) w.notes.push('Alloc_Sht was found but its layout was not recognised; using A100.'); }
  var A = AL ? null : sheets['A100 - Sch K1 Data'];
  if (!A) { if (!AL) w.notes.push('Sheet "A100 - Sch K1 Data" not found.'); }
  else {
    var hdr = -1;
    for (var i = 0; i < A.length; i++) if (String((A[i] || [])[0]).trim() === 'Interest #') { hdr = i; break; }
    if (hdr < 0) w.notes.push('A100 header row (Interest #) not found.');
    else {
      var f = function (re, nth) { var l = colOf(A, hdr, function (s) { return re.test(s); }); return l[nth || 0]; };
      var g = function (code, nth) { var l = colOf(A, hdr - 1, function (s) { return String(s).trim() === code; }); return l[nth || 0]; };
      var cols = {
        b5: g('5'), b11: g('11A'), b13h: g('13H'), b13ae1: g('13AE', 0), b13ae2: g('13AE', 1),
        u5: f(/050-BOX 5/), u13h: f(/130-BOX 13H/), u13ae: f(/131-BOX 13AE/),
        beg: f(/^Beginning of Year/), ni: f(/^Taxable Income$/), end: f(/^End of Year/),
        book: f(/^Book Ending/), liabBeg: f(/Recourse Liabilities - Beginning/), liabEnd: f(/Recourse Liabilities - Ending/)
      };
      var profit = colOf(A, hdr, function (s) { return /^Profit$/.test(s); });
      cols.pb = profit[0]; cols.pe = profit[1];
      w.a100.cols = cols;
      for (var r = hdr + 1; r < A.length; r++) {
        var row = A[r] || [];
        var pid = row[1];
        var rec = function () {
          return {
            name: String(row[2] || ''), b5: nv(row[cols.b5]), b11: nv(row[cols.b11]), b13h: -nv(row[cols.b13h]),
            b13ae: -(nv(row[cols.b13ae1]) + nv(row[cols.b13ae2])), u5: nv(row[cols.u5]), u13h: -nv(row[cols.u13h]), u13ae: -nv(row[cols.u13ae]),
            beg: nv(row[cols.beg]), ni: nv(row[cols.ni]), end: nv(row[cols.end]), book: nv(row[cols.book]),
            pb: nv(row[cols.pb]) * 100, pe: nv(row[cols.pe]) * 100, liabBeg: nv(row[cols.liabBeg]), liabEnd: nv(row[cols.liabEnd]),
            j: Math.abs(nv(row[cols.b13ae2]))
          };
        };
        if (typeof pid === 'number') { w.a100.rows[pid] = rec(); }
        else if (typeof row[cols.b5] === 'number') { w.a100.total = rec(); break; }
      }
    }
  }
  var K = sheets['KP_Capital Activity 2025'];
  if (K) {
    for (var i2 = 0; i2 < Math.min(K.length, 20); i2++) {
      var r2 = K[i2] || [];
      if (typeof r2[1] === 'number' && typeof r2[5] === 'number' && String(r2[4]).trim() === 'LP') w.commit[r2[1]] = r2[5];
    }
  } else w.notes.push('Sheet "KP_Capital Activity 2025" not found; commitment check skipped.');
  var PY = sheets['2024 K-01100'];
  if (PY) PY.forEach(function (r3) { if (typeof (r3 || [])[0] === 'number' && typeof r3[5] === 'number') w.pyEnd[r3[0]] = r3[5]; });
  var DEM = sheets['2024 K-02991'];
  if (DEM) DEM.forEach(function (r4) { if (typeof (r4 || [])[0] === 'number') w.pyTin[r4[0]] = { tin: String(r4[16] || ''), name: String(r4[4] || '') }; });
  var BT = sheets['BookTax'];
  if (BT) {
    var rowAE = -1;
    for (var i3 = 6; i3 < BT.length; i3++) { var rr = BT[i3] || []; if (/^13AE/.test(String(rr[1] || '')) && typeof rr[11] === 'number' && rr[11] !== 0) { rowAE = i3; break; } }
    if (rowAE < 0) w.notes.push('BookTax 13AE row not found; audit-fee M-1 check skipped.');
    else {
      var cells = [];
      for (var c2 = 30; c2 <= 40; c2++) {
        var h = String((BT[5] || [])[c2] || ''), v = (BT[rowAE] || [])[c2];
        if (h && typeof v === 'number' && v !== 0) cells.push({ h: h, v: v });
      }
      w.m1.cells = cells; w.m1.rowAE = rowAE + 1;
    }
    for (var i4 = 6; i4 < BT.length; i4++) {
      var r5 = BT[i4] || [];
      if (/SECTION 988/.test(String(r5[2] || '')) && typeof r5[6] === 'number' && r5[6] !== 0) { w.fx = { book: r5[6], reclass: nv(r5[7]), tax: nv(r5[9]), row: i4 + 1 }; break; }
    }
  } else w.notes.push('Sheet "BookTax" not found; M-1 and FX checks skipped.');
  var PBT = sheets['2024 BookTax'];
  if (PBT) {
    for (var i5 = 0; i5 < PBT.length; i5++) {
      var r6 = PBT[i5] || [];
      if (/^Total AE/.test(String(r6[4] || ''))) {
        var pos = 0;
        for (var c3 = 56; c3 < 62; c3++) if (typeof r6[c3] === 'number' && r6[c3] > 0) pos += r6[c3];
        w.m1.pyAddBack = pos; break;
      }
    }
  }
  var EA = sheets['PBC_Expense Analysis'];
  if (EA) {
    var tot = 0, n = 0;
    EA.forEach(function (r7) {
      var c = String((r7 || [])[2] || ''), v = (r7 || [])[6];
      if (typeof v === 'number' && (/Accrual - Audit Fee Q\d/i.test(c) || /Underaccrual of Audit/i.test(c))) { tot += v; n++; }
    });
    w.audit = { cyAccrual: tot, lines: n };
  }
  var AV = sheets['Allocation Values'];
  if (AV) {
    var s = { u5: 0, u13h: 0, u13ae: 0 };
    AV.forEach(function (r8) {
      var a = String((r8 || [])[0] || ''), v = nv((r8 || [])[2]);
      if (/Custom 2_050/.test(a)) s.u5 += Math.abs(v);
      if (/Custom 2_130/.test(a)) s.u13h += Math.abs(v);
      if (/Custom 2_131/.test(a)) s.u13ae += Math.abs(v);
    });
    w.allocVals = s;
  }
  return w;
}

/* ---------- checks ---------- */
var LINES = [
  ['b5', 'Box 5 interest income'], ['b11', 'Box 11A other portfolio (Sec. 988)'], ['b13h', 'Box 13H investment interest'],
  ['b13ae', 'Box 13AE portfolio deductions'], ['a20', 'Box 20A investment income'],
  ['beg', 'Item L beginning capital'], ['ni', 'Item L net income (loss)'], ['end', 'Item L ending capital'],
  ['u5', 'UBTI: Box 5'], ['u13h', 'UBTI: Box 13H'], ['u13ae', 'UBTI: Box 13AE']
];
function k1Vals(k) {
  var b = k.boxes, u = k.stmt.ubti;
  return {
    b5: b['5'] || 0, b11: b['11:A'] || b['11'] || 0, b13h: b['13:H'] || 0, b13ae: b['13:AE'] || 0, a20: b['20:A'] || 0,
    beg: k.L.beg || 0, ni: k.L.ni || 0, end: k.L.end || 0, u5: u.b5 || 0, u13h: u.b13h || 0, u13ae: u.b13ae || 0
  };
}
function wpVal(a, key) { return key === 'a20' ? a.b5 + a.b11 : a[key]; }

function runChecks(k1s, wb) {
  var SRC = wb.src || 'A100';
  var out = { findings: [], tie: [], foot: [], alloc: [], checks: [], stats: {}, notes: wb.notes.slice() };
  var F = out.findings;
  function add(sev, title, where, ev, act, extra) { var f = { sev: sev, title: title, where: where, ev: ev, act: act }; if (extra) for (var k in extra) f[k] = extra[k]; F.push(f); return f; }
  function check(name, ok, detail) { out.checks.push({ name: name, ok: ok, detail: detail || '' }); }
  var summary = k1s.filter(function (k) { return k.isSummary; })[0];
  var members = k1s.filter(function (k) { return !k.isSummary && k.partnerNo !== null; });
  var lps = members.filter(function (k) { return k.boxes['20:A'] !== undefined || (k.L.beg || 0) !== 0; });
  var gp = members.filter(function (k) { return lps.indexOf(k) < 0; });
  lps.sort(function (a, b) { return a.partnerNo - b.partnerNo; });
  if (!k1s.length) out.notes.push('No K-1 PDFs were read.');

  var diffs = 0, cells = 0;
  lps.forEach(function (k) {
    var a = wb.a100.rows[k.partnerNo];
    var v = k1Vals(k), rows = [];
    LINES.forEach(function (L) {
      var kv = v[L[0]], wv = a ? wpVal(a, L[0]) : null;
      var d = wv === null ? null : kv - wv; cells++; if (d) diffs++;
      rows.push({ key: L[0], label: L[1], k1: kv, wp: wv, diff: d });
    });
    out.tie.push({ id: 'p' + k.partnerNo, label: '#' + k.partnerNo + ' · ' + k.name, k: k, rows: rows });
    if (!a) add('med', 'No ' + SRC + ' row for partner #' + k.partnerNo, 'K-1 ' + k.name, 'Partner # ' + k.partnerNo + ' on the K-1 has no matching row in ' + SRC + '.', 'Check partner numbering between the K-1 and the workbook.');
  });
  if (summary) {
    var sv = k1Vals(summary), srows = [], t = wb.a100.total;
    LINES.forEach(function (L) {
      var kv = sv[L[0]], wv = t ? wpVal(t, L[0]) : null;
      var d = wv === null ? null : kv - wv; cells++; if (d) diffs++;
      srows.push({ key: L[0], label: L[1], k1: kv, wp: wv, diff: d });
    });
    out.tie.push({ id: 'sum', label: 'Summary partner (fund total)', k: summary, rows: srows });
    LINES.forEach(function (L) {
      var s = lps.reduce(function (acc, k) { return acc + k1Vals(k)[L[0]]; }, 0), kv = sv[L[0]];
      out.foot.push({ label: L[1], sum: s, summary: kv, diff: s - kv });
      if (s - kv) add('med', 'LP K-1s do not foot to the summary K-1: ' + L[1], 'Summary K-1', 'Sum of ' + lps.length + ' LP K-1s is ' + fmt(s) + ' versus ' + fmt(kv) + ' on the summary (difference ' + fmt(s - kv) + ').', 'Find the K-1 or the summary that is off.');
    });
  } else out.notes.push('No summary-partner K-1 was uploaded; footing and fund-total tie-out skipped.');
  check('K-1 line items tie to ' + SRC + '', diffs === 0, (cells - diffs) + ' of ' + cells + ' tie');
  out.tie.forEach(function (T) {
    T.rows.forEach(function (r) {
      if (!r.diff) return;
      var who = T.label.split(' · ')[0];
      if (r.key === 'u5') add(Math.abs(r.diff) <= 2 ? 'low' : 'med', 'UBTI Box 5 differs from workpaper (' + who + ')', T.k.name, 'K-1 statement shows ' + fmt(r.k1) + ', workpaper shows ' + fmt(r.wp) + ' (difference ' + fmt(r.diff) + ').', Math.abs(r.diff) <= 2 ? 'Likely rounding. Correct the K-1 to the workpaper or document the plug.' : 'Reconcile to ' + SRC + '.');
      else add('med', r.label + ' does not tie (' + who + ')', T.k.name, 'K-1 ' + fmt(r.k1) + ' versus workpaper ' + fmt(r.wp) + ' (difference ' + fmt(r.diff) + ').', 'Reconcile to ' + SRC + '.');
    });
  });

  var pctB = 0, pctE = 0;
  lps.forEach(function (k) {
    var b = k.boxes;
    var roll = (k.L.beg || 0) + (k.L.contrib || 0) + (k.L.ni || 0) + (k.L.other || 0) + (k.L.dist || 0);
    if (Math.abs(roll - (k.L.end || 0)) > 1) add('high', 'Item L does not roll (#' + k.partnerNo + ')', k.name, 'Beginning plus activity is ' + fmt(roll) + ' but ending is ' + fmt(k.L.end) + '.', 'Fix the capital account analysis.');
    var income = (b['5'] || 0) + (b['6a'] || 0) + (b['11:A'] || 0) + (b['8'] || 0) + (b['9a'] || 0) + (b['1'] || 0);
    if (b['20:A'] !== undefined && Math.abs(income - b['20:A']) > 1) add('low', 'Box 20A differs from income boxes (#' + k.partnerNo + ')', k.name, 'Boxes 1, 5, 6a, 8, 9a and 11A sum to ' + fmt(income) + ' versus Box 20A ' + fmt(b['20:A']) + '.', 'Confirm investment income reporting.');
    var ded = (b['13:H'] || 0) + (b['13:AE'] || 0);
    if (Math.abs((income - ded) - (k.L.ni || 0)) > 1) add('med', 'Net income is not income less deductions (#' + k.partnerNo + ')', k.name, 'Income ' + fmt(income) + ' less deductions ' + fmt(ded) + ' is ' + fmt(income - ded) + ' versus Item L ' + fmt(k.L.ni) + '.', 'Check for a box this review did not read.');
    var st = k.stmt.totals;
    [['b5', '5'], ['b11', '11:A'], ['b13h', '13:H'], ['b13ae', '13:AE']].forEach(function (p) {
      if (st[p[0]] !== null && st[p[0]] !== (b[p[1]] || 0)) add('med', 'Statement total differs from K-1 face (#' + k.partnerNo + ', ' + p[0] + ')', k.name, 'Statement ' + fmt(st[p[0]]) + ' versus face ' + fmt(b[p[1]] || 0) + '.', 'Align the supporting statement.');
    });
    var u = k.stmt.ubti;
    if (u.total !== null && ((u.b5 || 0) - (u.b13h || 0) - (u.b13ae || 0)) !== u.total) add('low', 'UBTI statement total does not foot (#' + k.partnerNo + ')', k.name, 'Components give ' + fmt((u.b5 || 0) - (u.b13h || 0) - (u.b13ae || 0)) + ' versus total ' + fmt(u.total) + '.', 'Re-foot the UBTI statement.');
    var pyT = wb.pyTin[k.partnerNo];
    if (!k.tin) add('high', 'Missing TIN (#' + k.partnerNo + ')', 'K-1 ' + k.name + ', Item E', 'Item E is blank.', "Enter the partner's TIN, or the entry the instructions prescribe for a foreign partner without a U.S. TIN (an all-zero entry is accepted).");
    else if (pyT && pyT.tin && pyT.tin !== k.tin) add('med', 'TIN differs from 2024 (#' + k.partnerNo + ')', k.name, 'K-1 shows ' + k.tin + ', 2024 demographics show ' + pyT.tin + '.', 'Confirm which is correct.');
    if (wb.pyEnd[k.partnerNo] !== undefined && wb.pyEnd[k.partnerNo] !== (k.L.beg || 0)) add('high', 'Beginning capital is not the 2024 ending (#' + k.partnerNo + ')', k.name, 'K-1 beginning ' + fmt(k.L.beg) + ' versus 2024 ending ' + fmt(wb.pyEnd[k.partnerNo]) + '.', 'Reconcile the roll-forward.');
    pctB += (k.J.profit || {}).beg || 0; pctE += (k.J.profit || {}).end || 0;
    if (!k.k3.pages) add('med', 'No K-3 pages found (#' + k.partnerNo + ')', k.name, 'No Schedule K-3 pages were detected in this PDF.', 'Confirm whether a K-3 is required for this partner.');
    else if (k.L.ni && (k.k3.text || '').indexOf(fmt(k.L.ni)) < 0) add('med', 'K-3 net income not found (#' + k.partnerNo + ')', k.name, 'Item L net ' + fmt(k.L.ni) + ' does not appear in the K-3 text.', 'Compare K-3 Part II line 55 and Part X to the K-1.');
    var miss = [];
    Object.keys(k.stmt.indexed).forEach(function (c) { if (k.stmt.indexed[c] && !k.stmt.present[c]) miss.push(c); });
    if (miss.length) add('med', 'Box 20 code without a statement (#' + k.partnerNo + ')', k.name, 'The index page lists code(s) ' + miss.join(', ') + ' but no supporting statement text was found.', 'Add the missing statement.');
  });
  if (lps.length) {
    var okPct = Math.abs(pctB - 100) < 0.00001 && Math.abs(pctE - 100) < 0.00001;
    check('Item J profit sums to 100% (beginning and ending)', okPct, pctB.toFixed(6) + '% / ' + pctE.toFixed(6) + '%');
    if (!okPct) add('high', 'Item J profit percentages do not sum to 100%', 'LP K-1s', 'Beginning ' + pctB.toFixed(6) + '%, ending ' + pctE.toFixed(6) + '%.', 'Fix the percentages.');
    lps.forEach(function (k) {
      var a = wb.a100.rows[k.partnerNo]; if (!a || !k.J.profit) return;
      if (Math.abs(k.J.profit.beg - a.pb) > 0.00001 || Math.abs(k.J.profit.end - a.pe) > 0.00001) add('med', 'Item J differs from ' + SRC + ' (#' + k.partnerNo + ')', k.name, 'K-1 ' + k.J.profit.beg + ' / ' + k.J.profit.end + ' versus ' + SRC + ' ' + a.pb.toFixed(6) + ' / ' + a.pe.toFixed(6) + '.', 'Reconcile.');
    });
  }
  gp.forEach(function (k) {
    var a = wb.a100.rows[k.partnerNo];
    var l = k.liab.recourse || {};
    if (a && ((l.beg || 0) !== a.liabBeg || (l.end || 0) !== a.liabEnd)) add('med', 'GP recourse liabilities differ from ' + SRC + '', k.name, 'K-1 ' + fmt(l.beg) + ' / ' + fmt(l.end) + ' versus ' + SRC + ' ' + fmt(a.liabBeg) + ' / ' + fmt(a.liabEnd) + '.', 'Reconcile.');
    else check('GP recourse liabilities tie to ' + SRC + '', !!a, fmt(l.beg) + ' / ' + fmt(l.end));
  });

  var totalC = Object.keys(wb.commit).reduce(function (s, k) { return s + wb.commit[k]; }, 0);
  var tot13h = lps.reduce(function (s, k) { return s + (k.boxes['13:H'] || 0); }, 0);
  var maxGap = 0;
  lps.forEach(function (k) {
    var c = wb.commit[k.partnerNo]; if (c === undefined || !totalC) return;
    var cp = c / totalC * 100, sh = tot13h ? (k.boxes['13:H'] || 0) / tot13h * 100 : 0, je = (k.J.profit || {}).end || 0;
    maxGap = Math.max(maxGap, Math.abs(sh - je));
    out.alloc.push({ no: k.partnerNo, name: k.name, commit: cp, share13h: sh, jb: (k.J.profit || {}).beg, je: je, gap: sh - je });
  });
  if (out.alloc.length) {
    check('Tax items follow commitment', out.alloc.every(function (a) { return Math.abs(a.commit - a.share13h) < 0.01; }), 'Box 13H share versus commitment %');
    if (maxGap > 0.01) add('low', 'Item J basis differs from the allocation basis', 'K-1 Item J versus Boxes 5, 11, 13H', 'Tax items follow commitment (partner #' + out.alloc[0].no + ': ' + out.alloc[0].commit.toFixed(4) + '%), while Item J reports book-capital percentages. Largest gap between 13H share and ending Item J: ' + maxGap.toFixed(4) + ' points.', 'Confirm the LPA supports allocating by commitment and that the Item J footnote is adequate.');
  }

  if (wb.m1.cells) {
    var rev = wb.m1.cells.filter(function (c) { return /audit/i.test(c.h) && c.v < 0; });
    var addb = wb.m1.cells.filter(function (c) { return c.v > 0; });
    var cy = wb.audit.cyAccrual || 0;
    if (rev.length && !addb.length && cy > 0) {
      var tj = lps.reduce(function (s, k) { var a = wb.a100.rows[k.partnerNo]; return s + (a ? a.j : 0); }, 0);
      var split = tj ? lps.filter(function (k) { var a = wb.a100.rows[k.partnerNo]; return a && a.j; }).map(function (k) { return '#' + k.partnerNo + ' ' + fmt(cy * wb.a100.rows[k.partnerNo].j / tj); }).join(', ') : '';
      add('med', 'Audit-fee M-1 is one-sided', 'BookTax row ' + wb.m1.rowAE + ' (13AE); PBC_Expense Analysis' + (wb.m1.pyAddBack ? '; 2024 BookTax' : ''),
        'BookTax reverses the prior-year accrual (' + rev.map(function (c) { return c.h + ' ' + fmt(c.v); }).join('; ') + ') but has no add-back for the 2025 audit accrual of ' + fmt(cy) + ' (' + wb.audit.lines + ' lines).' + (wb.m1.pyAddBack ? ' 2024 added back ' + fmt(wb.m1.pyAddBack) + '.' : ''),
        'Add back the portion of the 2025 accrual for work not performed by 12/31/25 (Reg. 1.461-4(d)(6)). If all of it, Box 13AE falls by about ' + fmt(cy) + ' in total' + (split ? ' (' + split + ')' : '') + '.');
      check('Audit-fee M-1 is symmetric', false, 'reversal without add-back');
    } else check('Audit-fee M-1 is symmetric', true, rev.length ? 'add-back present' : 'no reversal');
  }
  if (wb.fx) {
    add('low', 'FX forwards appear marked to market but are labeled Section 988', 'BookTax row ' + wb.fx.row + '; PBC_Hedging',
      'Box 11 of ' + fmt(wb.fx.tax) + ' is book realized ' + fmt(wb.fx.book) + ' plus a reclass of ' + fmt(wb.fx.reclass) + ' for the change in unrealized forwards.',
      'Document the position (Section 988 realization versus mark-to-market). Swing for the year: ' + fmt(Math.abs(wb.fx.reclass)) + '.');
  }
  var tt = wb.a100.total;
  if (tt && (wb.allocVals.u13h || wb.allocVals.u13ae)) {
    var bad = [];
    [['u13h', '130'], ['u13ae', '131'], ['u5', '050']].forEach(function (p) {
      if (wb.allocVals[p[0]] && Math.abs(wb.allocVals[p[0]] - Math.abs(tt[p[0]])) > 0) bad.push('row ' + p[1] + ': ' + fmt(wb.allocVals[p[0]]) + ' vs ' + fmt(Math.abs(tt[p[0]])));
    });
    if (bad.length) add('low', 'Allocation Values tab is stale', 'Allocation Values, custom 2 rows', 'UBTI totals differ from ' + SRC + ' (' + bad.join('; ') + '). The K-1s follow ' + SRC + '.', 'Refresh the tab or confirm it is not the import source.');
    check('Allocation Values UBTI ties to ' + SRC + '', !bad.length, bad.join('; '));
  }
  check('Statement and K-3 pages present for each LP', lps.length > 0 && lps.every(function (k) { return k.k3.pages > 0; }), lps.length + ' LP K-1s');
  /* ---------- review checklist coverage ---------- */
  var CL = [];
  function item(grp, n, text, status, detail) { CL.push({ grp: grp, n: n, text: text, status: status, detail: detail || '' }); }
  function names(arr) { return 'partner' + (arr.length > 1 ? 's ' : ' ') + arr.map(function (k) { return k.partnerNo; }).join(', '); }
  var all = members.slice().sort(function (a, b) { return a.partnerNo - b.partnerNo; });
  function roleGp(k) { var a = wb.a100.rows[k.partnerNo]; return a && a.role ? a.role === 'GP' : gp.indexOf(k) >= 0; }
  function wpFinal(k) { var a = wb.a100.rows[k.partnerNo]; return a && a.final ? a.final === 'Y' : null; }
  var withMarks = all.filter(function (k) { return k.marks; });
  var marksOk = all.length > 0 && withMarks.length === all.length;
  var noMarks = 'Checkbox marks were not read from the PDF; check by eye.';

  // Summary K-1
  var tieDiffs = out.tie.reduce(function (s, t) { return s + t.rows.filter(function (r) { return r.diff; }).length; }, 0);
  item('Summary K-1', '1', 'Tie out each number on the K-1 to the Book-To-Tax; total taxable and each line item to the dollar', cells ? (tieDiffs ? 'flag' : 'pass') : 'manual',
    cells ? (cells - tieDiffs) + ' of ' + cells + ' line items tie to ' + SRC + '. See Tie-out tab.' : 'No ' + SRC + ' data read.');
  var capBad = [], capN = 0, capOk = wb.src === 'Alloc_Sht';
  if (capOk) {
    var capSet = all.concat(summary ? [summary] : []);
    capSet.forEach(function (k) {
      var a = k.isSummary ? wb.a100.total : wb.a100.rows[k.partnerNo];
      if (!a || a.txC === null || a.txC === undefined) return;
      capN++;
      var d = [];
      if ((k.L.contrib || 0) !== a.txC) d.push('contributions ' + fmt(k.L.contrib || 0) + ' vs ' + fmt(a.txC));
      if (Math.abs(k.L.dist || 0) !== Math.abs(a.txD || 0)) d.push('withdrawals ' + fmt(k.L.dist || 0) + ' vs ' + fmt(a.txD || 0));
      if ((k.L.end || 0) !== a.end) d.push('ending tax capital ' + fmt(k.L.end || 0) + ' vs ' + fmt(a.end));
      if (d.length) capBad.push({ k: k, d: d });
    });
  }
  item('Summary K-1', '2', 'Tax capital items on page 2 (contributions, withdrawals, ending tax basis) tie to Alloc_Sht', !capOk || !capN ? 'manual' : capBad.length ? 'flag' : 'pass',
    !capOk ? 'Alloc_Sht was not read, so the tax capital columns are not available.' : !capN ? 'No Alloc_Sht tax contribution or distribution columns were found.' :
    capBad.length ? capBad.map(function (x) { return (x.k.isSummary ? 'Summary' : 'partner ' + x.k.partnerNo) + ': ' + x.d.join('; '); }).join(' | ') :
    'Item L contributions, withdrawals and ending tax capital agree with Alloc_Sht for ' + capN + ' K-1s (including the summary).' + (all.every(function (k) { var a = wb.a100.rows[k.partnerNo]; return a && !a.txC && !a.txD; }) ? ' Contributions and withdrawals are zero for the year, so only ending tax capital is a real test.' : ''));
  capBad.forEach(function (x) { add('high', 'Item L tax capital does not tie to Alloc_Sht (' + (x.k.isSummary ? 'Summary' : 'partner ' + x.k.partnerNo) + ')', x.k.name, x.d.join('; ') + '.', 'Reconcile Item L to the Alloc_Sht Tax_Cont, Tax_Dist and Tax_Cap_End columns.'); });
  var eins = {}, addrs = {};
  all.concat(summary ? [summary] : []).forEach(function (k) { if (k.ein) eins[k.ein] = 1; if (k.fundAddr) addrs[k.fundAddr] = 1; });
  var einList = Object.keys(eins), addrList = Object.keys(addrs);
  var einBad = einList.some(function (e) { return !/^\d{2}-\d{7}$/.test(e) || /^0+$/.test(e.replace('-', '')); });
  if (einList.length) {
    var s3 = einList.length === 1 && addrList.length === 1 && !einBad;
    item('Summary K-1', '3', "Fund's tax ID and fund address are correct", s3 ? 'info' : 'flag',
      (s3 ? 'Consistent on every K-1: EIN ' + einList[0] + '; ' + addrList[0] + '. Confirm against the fund records.' : 'EIN or address differs between K-1s: ' + einList.join(', ') + ' | ' + addrList.join(' | ')));
    if (!s3) add('high', 'Fund EIN or address differs between K-1s', 'K-1 Item A / B', 'EINs: ' + einList.join(', ') + '. Addresses: ' + addrList.join(' | ') + '.', 'Correct the fund setup so every K-1 shows the same EIN and address.');
  } else item('Summary K-1', '3', "Fund's tax ID and fund address are correct", 'manual', 'Fund EIN was not read.');
  var irsBad = all.filter(function (k) { return k.irs && !/^E-?FILE$/i.test(k.irs); });
  var irsMissing = all.filter(function (k) { return !k.irs; });
  item('Summary K-1', '4', 'IRS center should be EFILE', !all.length ? 'manual' : irsBad.length ? 'flag' : irsMissing.length ? 'manual' : 'pass',
    irsBad.length ? 'Item C reads "' + irsBad[0].irs + '" on ' + names(irsBad) : irsMissing.length ? 'Item C not read on ' + names(irsMissing) : 'Item C reads EFILE on all ' + all.length + ' K-1s.');
  if (irsBad.length) add('med', 'IRS center is not EFILE', 'K-1 Item C', 'Item C reads "' + irsBad[0].irs + '" on ' + names(irsBad) + '.', 'Set the IRS center to EFILE.');
  var begBad = F.filter(function (f) { return /^Beginning capital is not the 2024 ending/.test(f.title); });
  item('Summary K-1', '5', 'Beginning tax basis, 704(c) Item N and nonrecourse tie to last year K-1s', wb.pyEnd && Object.keys(wb.pyEnd).length ? (begBad.length ? 'flag' : 'pass') : 'manual',
    (Object.keys(wb.pyEnd || {}).length ? 'Beginning capital ' + (begBad.length ? 'differs from 2024 ending for ' + begBad.length + ' partner(s). ' : 'ties to the 2024 ending for each partner. ') : 'No 2024 capital data read. ') + 'Item N (704(c)) and beginning liabilities are not in the workbook; check them against the 2024 K-1s.');
  var k3ni = lps.filter(function (k) { return k.k3.pages && k.L.ni && (k.k3.text || '').indexOf(fmt(k.L.ni)) < 0; });
  item('Summary K-1', '9', 'K-3 Part II line 55 net income ties to the K-1 taxable income, excluding foreign taxes', !lps.length ? 'manual' : !lps.every(function (k) { return k.k3.pages; }) ? 'flag' : k3ni.length ? 'flag' : 'pass',
    !lps.length ? 'No LP K-1s read.' : k3ni.length ? 'Item L net income not found in the K-3 of ' + names(k3ni) : 'Item L net income appears in the K-3 text of every LP. Confirm it is line 55 and excludes foreign taxes.');
  var foreignTax = all.filter(function (k) { return (k.boxes['21'] || 0) !== 0; });
  var hasK3 = all.filter(function (k) { return k.k3.pages; });
  item('Summary K-1', '10', 'K-3 foreign interest, dividends and taxes broken out by country code; attach the BEAM Part II statement (3020101.Ptr.2021.K3-II-1)', 'manual',
    (hasK3.length ? 'K-3 pages found on ' + hasK3.length + ' K-1s. ' : 'No K-3 pages read. ') + 'Country codes and the BEAM statement need a visual check.');
  var p3 = hasK3.filter(function (k) { return /Part III\s+Other Information for Preparation/.test(k.k3.text || ''); });
  item('Summary K-1', '11', 'K-3 Part III assets are in the proper buckets', 'manual', 'Part III is present on ' + p3.length + ' of ' + hasK3.length + ' K-3s. Bucket placement needs a visual check.');
  item('Summary K-1', '12', 'K-3 Part I Box 5: mark passive income if any; attach the BEAM statement (3010502.Ptr.2022.K3-I-5 Worksheet 1 Only)', 'manual', 'Checkboxes on K-3 pages are not read.');
  item('Summary K-1', '13', 'K-3 Part III: mark PAID if there are foreign taxes', 'manual',
    foreignTax.length ? 'Box 21 foreign taxes are present on ' + names(foreignTax) + '. Confirm Paid is marked.' : 'No Box 21 foreign taxes on the K-1 faces. Confirm none are reported on the K-3.');

  // Individual K-1s
  var sample = [];
  if (all.length) {
    var seen = {};
    function pick(k, why) { if (k && !seen[k.partnerNo]) { seen[k.partnerNo] = 1; sample.push('partner ' + k.partnerNo + ' (' + why + ')'); } }
    gp.forEach(function (k) { pick(k, 'GP'); });
    pick(lps[0], 'first'); pick(lps[lps.length - 1], 'last');
    var byType = {};
    lps.forEach(function (k) { var t = (k.entityType || 'type not read').toUpperCase(); if (!byType[t]) { byType[t] = 1; pick(k, t.toLowerCase()); } });
    lps.slice().sort(function (a, b) { return Math.abs(b.L.end || 0) - Math.abs(a.L.end || 0); }).slice(0, 2).forEach(function (k) { pick(k, 'large'); });
  }
  item('Individual K-1s', '1', 'Tie out every number on a sample of K-1s: GP, first and last partner, each entity type, large investors', all.length ? 'info' : 'manual',
    all.length ? 'Suggested sample: ' + sample.join('; ') + '. The tie-out tab already covers every LP line item.' : 'No K-1s read.');
  var tinBad = all.filter(function (k) { return !k.tin; });
  item('Individual K-1s', '3', 'Each investor has a Tax ID and the address matches last year', !all.length ? 'manual' : tinBad.length ? 'flag' : 'manual',
    (tinBad.length ? 'Missing TIN on ' + names(tinBad) + '. ' : 'All investors have a TIN (all-zero entries accepted). ') + 'Address versus last year is not in the workbook; check it against the 2024 K-1s.');
  item('Individual K-1s', '4', 'No addresses cut off (use the 5-line print option in AMP)', 'manual', 'Check the Extracted data tab or the PDF for truncated lines.');
  var zipBad = [];
  all.forEach(function (k) { if (k.addr && k.addr.us && k.addr.zip && k.addr.zip.length !== 5 && k.addr.zip.length !== 9) zipBad.push(k); });
  var addrRead = all.filter(function (k) { return k.addr; });
  item('Individual K-1s', '5', 'US zip codes are 5 or 9 digits (catches a lost leading zero, 07030 shown as 7030)', !all.length ? 'manual' : zipBad.length ? 'flag' : 'pass',
    zipBad.length ? 'US zip is not 5 or 9 digits on ' + zipBad.map(function (k) { return 'partner ' + k.partnerNo + ' (' + k.addr.zip + ')'; }).join(', ') : 'All US zip codes are 5 or 9 digits on ' + addrRead.length + ' K-1 address blocks.');
  zipBad.forEach(function (k) { add('med', 'Zip code is not 5 or 9 digits (#' + k.partnerNo + ')', k.name, 'US address shows zip "' + k.addr.zip + '" (' + k.addr.line + '): ' + k.addr.zip.length + ' digits.', 'Fix the zip (a leading zero is often lost) and recheck the address.'); });
  var h1None = [], h1Both = [], h1Mismatch = [];
  withMarks.forEach(function (k) {
    var m = k.marks;
    if (!m.dom && !m.foreign) h1None.push(k); else if (m.dom && m.foreign) h1Both.push(k);
    else if (k.addr && ((k.addr.us && m.foreign) || (k.addr.foreign && m.dom))) h1Mismatch.push(k);
  });
  item('Individual K-1s', '6', 'Each K-1 is marked Domestic or Foreign in Box H1', !marksOk ? 'manual' : (h1None.length || h1Both.length || h1Mismatch.length) ? 'flag' : 'pass',
    !marksOk ? noMarks : (h1None.length ? 'No H1 mark on ' + names(h1None) + '. ' : '') + (h1Both.length ? 'Both marked on ' + names(h1Both) + '. ' : '') + (h1Mismatch.length ? 'H1 disagrees with the address country on ' + names(h1Mismatch) + '. ' : '') ||
      'H1 marked on all ' + all.length + ' K-1s (' + withMarks.filter(function (k) { return k.marks.foreign; }).length + ' foreign), consistent with the address.');
  if (marksOk && !(h1None.length || h1Both.length || h1Mismatch.length)) CL[CL.length - 1].detail = 'H1 marked on all ' + all.length + ' K-1s (' + withMarks.filter(function (k) { return k.marks.foreign; }).length + ' foreign) and consistent with the address country.';
  h1None.concat(h1Both).concat(h1Mismatch).forEach(function (k) { add('med', 'Box H1 issue (#' + k.partnerNo + ')', k.name, h1None.indexOf(k) >= 0 ? 'Neither Domestic nor Foreign is marked.' : h1Both.indexOf(k) >= 0 ? 'Both Domestic and Foreign are marked.' : 'H1 does not match the address country (' + (k.addr && k.addr.line) + ').', 'Mark H1 to match the partner.'); });
  var gBad = [];
  withMarks.forEach(function (k) {
    var isGp = roleGp(k), m = k.marks;
    if ((isGp && !m.gp) || (!isGp && !m.lp) || (m.gp && m.lp)) gBad.push(k);
  });
  item('Individual K-1s', '7', 'GP marked as GP and all limited partners marked LP in Box G', !marksOk || !gp.length ? 'manual' : gBad.length ? 'flag' : 'pass',
    !marksOk ? noMarks : !gp.length ? 'No GP K-1 identified.' : gBad.length ? 'Box G is wrong or blank on ' + names(gBad) : 'Box G agrees with the partner role' + (wb.src === 'Alloc_Sht' ? ' in Alloc_Sht' : '') + ' on all ' + all.length + ' K-1s (' + gp.length + ' GP, ' + lps.length + ' LP).');
  gBad.forEach(function (k) { add('med', 'Box G mark is wrong (#' + k.partnerNo + ')', k.name, 'Box G ' + (k.marks.gp ? 'GP' : k.marks.lp ? 'LP' : 'blank') + ' but the partner is treated as ' + (roleGp(k) ? 'the GP' : 'an LP') + '.', 'Correct Box G.'); });
  var dre = all.filter(function (k) { return /DISREGARDED|\bDRE\b/i.test(k.entityType || ''); });
  item('Individual K-1s', '8', 'All DREs marked in Box H2 with information populating', dre.length ? 'manual' : all.length ? 'pass' : 'manual',
    dre.length ? 'Entity type suggests a disregarded entity on ' + names(dre) + '; check H2.' : 'No partner entity type reads as a disregarded entity.');
  var finals = all.filter(function (k) { return k.marks && k.marks.final; });
  var finBadCap = finals.filter(function (k) { return (k.L.end || 0) !== 0; });
  item('Individual K-1s', '9', 'Investors with ending book capital and CY accrued withdrawals are not marked final; ending tax basis shown on the face', marksOk ? (finBadCap.length ? 'flag' : 'info') : 'manual',
    !marksOk ? noMarks : finBadCap.length ? 'Marked Final with ending capital on ' + names(finBadCap) : (finals.length ? 'Final K-1 marked on ' + names(finals) + ' with zero ending capital. ' : 'No K-1 is marked Final. ') + 'Accrued withdrawals are not an input; confirm none apply.');
  finBadCap.forEach(function (k) { add('high', 'Final K-1 marked but capital remains (#' + k.partnerNo + ')', k.name, 'Item L ending capital is ' + fmt(k.L.end) + '.', 'Unmark Final or correct the capital.'); });
  var finLiab = finals.filter(function (k) { return Object.keys(k.liab || {}).some(function (c) { return (k.liab[c].end || 0) !== 0; }); });
  item('Individual K-1s', '10', 'All final-year partners have zero ending liabilities', marksOk ? (finLiab.length ? 'flag' : 'pass') : 'manual',
    !marksOk ? noMarks : finLiab.length ? 'Ending liabilities on a Final K-1: ' + names(finLiab) : finals.length ? 'Final partners have zero ending liabilities.' : 'No Final K-1s to test.');
  finLiab.forEach(function (k) { add('med', 'Final K-1 has ending liabilities (#' + k.partnerNo + ')', k.name, 'Part K1 ending liabilities are not zero.', 'Zero the ending liabilities on final K-1s.'); });
  item('Individual K-1s', '11', 'Feeder funds: mark the lower-tier liabilities box (K2) when liabilities come from the master fund', 'manual', 'Applies to feeder funds only. Not tested.');
  var redeemed = lps.filter(function (k) { return k.marks && (k.L.beg || 0) !== 0 && (k.L.end || 0) === 0 && !k.marks.final; });
  var finMis = all.filter(function (k) { var f = wpFinal(k); return k.marks && f !== null && f !== !!k.marks.final; });
  item('Individual K-1s', '12', 'Final box marked for PY accrued withdrawals or full redemptions with no accrued withdrawals; accrued withdrawals show only line 19A', marksOk ? ((redeemed.length || finMis.length) ? 'flag' : 'info') : 'manual',
    !marksOk ? noMarks : finMis.length ? 'Final K-1 mark disagrees with the ' + wb.src + ' Final Partner flag on ' + names(finMis) : redeemed.length ? 'Beginning capital but zero ending capital and no Final mark on ' + names(redeemed) : 'No full redemptions found without a Final mark. Prior-year accrued withdrawals are not an input; confirm none apply.');
  finMis.forEach(function (k) { add('high', 'Final K-1 mark differs from ' + wb.src + ' (#' + k.partnerNo + ')', k.name, wb.src + ' Final Partner is ' + (wpFinal(k) ? 'Y' : 'N') + ' but the K-1 Final box is ' + (k.marks.final ? 'marked' : 'blank') + '.', 'Align the Final K-1 box with the workpaper.'); });
  redeemed.forEach(function (k) { add('med', 'Full redemption without a Final mark (#' + k.partnerNo + ')', k.name, 'Beginning capital ' + fmt(k.L.beg) + ' and ending capital 0, but Final K-1 is not marked.', 'Mark Final or explain.'); });
  var b16 = all.filter(function (k) { return k.marks && ((k.k3.pages > 0) !== !!k.marks.box16); });
  item('Individual K-1s', '15', 'Box 16 is marked if a K-3 is attached', marksOk ? (b16.length ? 'flag' : 'pass') : 'manual',
    !marksOk ? noMarks : b16.length ? 'Box 16 and K-3 pages disagree on ' + names(b16) : 'Box 16 matches the K-3 attachment on all ' + all.length + ' K-1s.');
  b16.forEach(function (k) { add('med', 'Box 16 does not match K-3 (#' + k.partnerNo + ')', k.name, 'Box 16 is ' + (k.marks.box16 ? 'marked' : 'blank') + ' and ' + k.k3.pages + ' K-3 page(s) were found.', 'Mark Box 16 only when a K-3 is attached.'); });
  item('Individual K-1s', '17', 'K-3 is marked final if the K-1 is marked final', marksOk ? (finals.length ? 'manual' : 'pass') : 'manual',
    !marksOk ? noMarks : finals.length ? 'Final K-1 on ' + names(finals) + '; check the K-3 final box.' : 'No K-1 is marked Final, so no final K-3 is expected.');

  // State filings from partner addresses
  var RULE = { CA: 'gp', FL: 'gp', NE: 'gp', GA: 'any', NJ: 'any', OR: 'any', HI: 'ind', MO: 'ind', IN: 'its', NY: 'its', WV: 'its', PA: 'its' };
  var STN = { CA: 'California', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', IN: 'Indiana', MO: 'Missouri', NE: 'Nebraska', NJ: 'New Jersey', NY: 'New York', OR: 'Oregon', PA: 'Pennsylvania', WV: 'West Virginia' };
  var trig = {};
  all.forEach(function (k) {
    if (!k.addr || !k.addr.us || !RULE[k.addr.state]) return;
    var t = (k.entityType || ''), cls = /INDIVIDUAL|NATURAL/i.test(t) ? 'ind' : /TRUST/i.test(t) ? 'trust' : /ESTATE/i.test(t) ? 'estate' : 'other';
    var isGp = roleGp(k), r = RULE[k.addr.state], hit = r === 'any' || (r === 'gp' && isGp) || (r === 'ind' && cls === 'ind') || (r === 'its' && (cls === 'ind' || cls === 'trust' || cls === 'estate'));
    var unsure = !t && r !== 'any' && r !== 'gp';
    if (hit || unsure) (trig[k.addr.state] = trig[k.addr.state] || []).push('partner ' + k.partnerNo + (unsure ? ' (entity type not read)' : ''));
  });
  var trigStates = Object.keys(trig);
  item('State filings', '14', 'Residency report: state K-1s to add (NJ, PA, etc.)', !addrRead.length ? 'manual' : trigStates.length ? 'flag' : 'pass',
    !addrRead.length ? 'Partner addresses were not read.' : trigStates.length ? trigStates.map(function (s) { return STN[s] + ' (' + trig[s].join(', ') + ')'; }).join('; ') + ' may require a state filing.' : 'No partner has a US address in a state on the checklist (CA, FL, GA, HI, IN, MO, NE, NJ, NY, OR, PA, WV). Based on K-1 addresses, not the residency report; DREs owned by a PA resident are not tested.');
  trigStates.forEach(function (s) { add('med', STN[s] + ' state filing may be required', 'Partner ' + trig[s].join(', '), 'Resident partner(s) in ' + STN[s] + ' per the K-1 address.', 'Confirm the filing requirement and add the state K-1.'); });
  out.checklist = CL;
  var rank = { high: 0, med: 1, low: 2 };
  F.sort(function (a, b) { return rank[a.sev] - rank[b.sev]; });
  F.forEach(function (f, i) { f.n = i + 1; });
  out.stats = { k1s: k1s.length, lps: lps.length, cells: cells, tied: cells - diffs, findings: F.length };
  return out;
}

var api = { parseK1: parseK1, parseWorkbook: parseWorkbook, runChecks: runChecks, fmt: fmt, toNum: toNum, LINES: LINES, k1Vals: k1Vals };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.K1Core = api;
})(typeof self !== 'undefined' ? self : this);
