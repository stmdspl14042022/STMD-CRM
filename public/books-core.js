// Double-entry engine. Every voucher in the app is turned into balanced postings here;
// all reports (ledgers, trial balance, P&L, balance sheet, outstanding, GST) are built from them.
import { calc, noteCalc, n2 } from "./gst-core.js";
import { balances, qtyAt } from "./stock-core.js";

/* Tally-style groups: [name, nature A/L/I/E, side for P&L: direct/indirect] */
export const GROUPS = [
  ["Capital Account", "L"], ["Reserves & Surplus", "L"], ["Loans (Liability)", "L"], ["Current Liabilities", "L"], ["Duties & Taxes", "L"], ["Provisions", "L"], ["Sundry Creditors", "L"],
  ["Fixed Assets", "A"], ["Investments", "A"], ["Current Assets", "A"], ["Bank Accounts", "A"], ["Cash-in-Hand", "A"], ["Sundry Debtors", "A"], ["Loans & Advances (Asset)", "A"], ["Deposits (Asset)", "A"], ["Stock-in-Hand", "A"],
  ["Sales Accounts", "I", "direct"], ["Direct Incomes", "I", "direct"], ["Indirect Incomes", "I", "indirect"],
  ["Purchase Accounts", "E", "direct"], ["Direct Expenses", "E", "direct"], ["Indirect Expenses", "E", "indirect"]
];
export const groupOf = g => GROUPS.find(x => x[0] === g) || ["?", "A"];

/* System ledgers the engine posts to. ids are fixed; names can be renamed by the user. */
export const SYSTEM = [
  ["cash", "Cash", "Cash-in-Hand"], ["bank-main", "Bank account", "Bank Accounts"],
  ["debtors", "Sundry debtors (customers)", "Sundry Debtors"], ["creditors", "Sundry creditors (vendors)", "Sundry Creditors"],
  ["sales", "Sales – electronic components", "Sales Accounts"], ["purchases", "Purchases – electronic components", "Purchase Accounts"],
  ["customs", "Customs duty (BCD & SWS)", "Direct Expenses"], ["freight-in", "Freight & clearing inward", "Direct Expenses"], ["smt-charges", "SMT job work charges", "Direct Expenses"],
  ["out-cgst", "Output CGST", "Duties & Taxes"], ["out-sgst", "Output SGST", "Duties & Taxes"], ["out-igst", "Output IGST", "Duties & Taxes"],
  ["in-cgst", "Input CGST", "Duties & Taxes"], ["in-sgst", "Input SGST", "Duties & Taxes"], ["in-igst", "Input IGST", "Duties & Taxes"],
  ["tds-payable", "TDS payable", "Duties & Taxes"], ["tds-receivable", "TDS receivable", "Loans & Advances (Asset)"],
  ["round-off", "Round off", "Indirect Expenses"], ["capital", "Capital account", "Capital Account"],
  ["salary", "Salaries & wages", "Indirect Expenses"], ["pf-er", "Employer PF, EDLI & admin", "Indirect Expenses"], ["esi-er", "Employer ESI", "Indirect Expenses"],
  ["salary-payable", "Salary payable", "Provisions"], ["pf-payable", "PF payable", "Current Liabilities"], ["esi-payable", "ESI payable", "Current Liabilities"],
  ["pt-payable", "Professional tax payable", "Current Liabilities"], ["reimb-payable", "Expense reimbursements payable", "Current Liabilities"],
  ["salary-advance", "Salary advances to staff", "Loans & Advances (Asset)"]
].map(([id, name, group]) => ({ id, name, group, system: true }));
export const DEFAULT_EXPENSES = ["Rent", "Electricity", "Telephone & internet", "Travelling", "Local conveyance", "Office expenses", "Bank charges", "Professional fees", "Repairs & maintenance", "Printing & stationery", "Staff welfare", "Courier & postage", "Freight outward", "Discount allowed", "Software & subscriptions", "Miscellaneous expenses"]
  .map(name => ({ id: "x-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, ""), name, group: "Indirect Expenses" }));

/** All ledgers: system + default expense heads + user-created; user docs override names/openings */
export function allAccounts(S) {
  const m = new Map(); for (const a of [...SYSTEM, ...DEFAULT_EXPENSES]) m.set(a.id, { ...a });
  for (const a of S.accounts || []) m.set(a.id, { ...(m.get(a.id) || {}), ...a });
  return [...m.values()].filter(a => !a.hidden);
}
const live = d => d.status !== "Cancelled";
const inRange = (d, from, to) => (!from || d >= from) && (!to || d <= to);
const gstSplit = (amt, rate, intra) => intra ? { c: n2(amt * rate / 200), s: n2(amt * rate / 200), i: 0 } : { c: 0, s: 0, i: n2(amt * rate / 100) };

/** Purchase bill totals (domestic GST, or import with customs) */
export function billCalc(b, ctx) {
  const v = ctx.party(b.party) || {}, intra = (v.st || "09") === "09", imp = b.kind === "import", fx = imp ? (+b.fx || 1) : 1;
  let ass = 0, cg = 0, sg = 0, ig = 0;
  const lines = (b.lines || []).filter(l => l.p || l.acct).map(l => {
    const p = l.p ? ctx.part(l.p) || {} : {}, g = imp ? 0 : +(l.gst ?? p.gst ?? 18), tx = n2(l.q * l.r * fx), t = imp ? { c: 0, s: 0, i: 0 } : gstSplit(tx, g, intra);
    ass += tx; cg += t.c; sg += t.s; ig += t.i; return { ...l, part: p, g, tx, ...t };
  });
  const other = imp ? 0 : n2(+b.freight || 0), ot = imp ? { c: 0, s: 0, i: 0 } : gstSplit(other, +(b.freightGst ?? 18), intra);
  const svc = imp ? 0 : n2(+b.svc || 0), st = imp ? { c: 0, s: 0, i: 0 } : gstSplit(svc, +(b.svcGst ?? 18), intra);
  cg += ot.c + st.c; sg += ot.s + st.s; ig += ot.i + st.i;
  ass = n2(ass); cg = n2(cg); sg = n2(sg); ig = n2(ig);
  const raw = n2(ass + other + svc + cg + sg + ig), total = imp ? ass : Math.round(raw);
  const duty = imp ? n2((+b.bcd || 0) + (+b.sws || 0)) : 0, cigst = imp ? n2(+b.cigst || 0) : 0;
  return { lines, ass, other, svc, cg, sg, ig, raw, total, round: imp ? 0 : n2(total - raw), intra, imp, duty, cigst, vendor: v };
}
/** Direct expense / payment-to-ledger GST */
export const payCalc = p => { const tx = n2(+p.taxable || 0), g = +p.gst || 0, t = g ? gstSplit(tx, g, p.intra !== "no") : { c: 0, s: 0, i: 0 }; return { tx, ...t, gross: n2(tx + t.c + t.s + t.i) }; };
export const claimCalc = c => payCalc({ taxable: c.taxable ?? c.amount, gst: c.itc === "yes" ? c.gst : 0, intra: c.intra });

/**
 * Build postings. S = app state; ctx = {part, party}. Returns array of
 * { date, vt, vno, src, id, acct, party, amt (Dr +, Cr −), nar }
 */
export function postings(S, ctx) {
  const P = [], from = (S.settings || {}).booksFrom || "2000-01-01";
  const add = (doc, vt, vno, src, rows, nar) => {
    const r = rows.filter(x => Math.abs(x[2]) >= 0.005);
    const diff = n2(r.reduce((a, x) => a + x[2], 0));
    if (Math.abs(diff) >= 0.005) r.push(["round-off", null, -diff]); // never leave a voucher unbalanced
    r.forEach(([acct, party, amt]) => P.push({ date: doc.date, vt, vno, src, id: doc.id, acct, party, amt: n2(amt), nar: nar || doc.notes || "" }));
  };
  for (const d of S.inv || []) {
    if (!live(d) || d.date < from) continue; const c = calc(d, ctx);
    add(d, "Sales", d.no, "inv", [["debtors", d.party, c.total], ["sales", null, -c.goods], ["x-freight-outward", null, -c.freight.tx], ["out-cgst", null, -c.cg], ["out-sgst", null, -c.sg], ["out-igst", null, -c.ig], ["x-discount-allowed", null, c.disc], ["round-off", null, -c.round]], "Sales invoice " + d.no);
  }
  // Credit note credits the party's account, debit note debits it. Sales side reverses (or adds to) sales and output GST;
  // purchase side does the same to purchases and input GST.
  for (const d of S.notes || []) {
    if (!live(d) || d.date < from) continue; const c = noteCalc(d, ctx), k = d.type === "DN" ? 1 : -1, lbl = d.type === "DN" ? "Debit note" : "Credit note";
    const rows = d.side === "purchase"
      ? [["creditors", d.party, k * c.total], [d.acct || "purchases", null, -k * c.goods], ["freight-in", null, -k * c.freight], ["in-cgst", null, -k * c.cg], ["in-sgst", null, -k * c.sg], ["in-igst", null, -k * c.ig], ["round-off", null, -k * c.round]]
      : [["debtors", d.party, k * c.total], [d.acct || "sales", null, -k * c.goods], ["x-freight-outward", null, -k * c.freight], ["out-cgst", null, -k * c.cg], ["out-sgst", null, -k * c.sg], ["out-igst", null, -k * c.ig], ["round-off", null, -k * c.round]];
    add(d, lbl, d.no, "notes", rows, lbl + " " + d.no + (d.invNo ? " against " + d.invNo : "") + (d.reason ? " · " + d.reason : ""));
  }
  for (const b of S.bills || []) {
    if (!live(b) || b.date < from) continue; const c = billCalc(b, ctx);
    const rows = [["purchases", null, c.ass], ["freight-in", null, c.other], [b.svcAcct || "smt-charges", null, c.svc], ["in-cgst", null, c.cg], ["in-sgst", null, c.sg], ["in-igst", null, c.ig], ["round-off", null, c.round], ["creditors", b.party, -c.total]];
    if (c.imp) rows.push(["customs", null, c.duty], ["in-igst", null, c.cigst], [b.dutyFrom || "bank-main", null, -(c.duty + c.cigst)]);
    add(b, "Purchase", b.no, "bills", rows, "Purchase bill " + (b.billNo || b.no));
  }
  for (const r of S.receipts || []) {
    if (!live(r) || r.date < from) continue;
    add(r, "Receipt", r.no, "receipts", [[r.acct || "bank-main", null, +r.amount], ["tds-receivable", null, +r.tds || 0], ["debtors", r.party, -(+r.amount + (+r.tds || 0))]], r.notes || ("Received " + (r.ref || "")));
  }
  for (const p of S.payments || []) {
    if (!live(p) || p.date < from) continue; const tds = +p.tds || 0;
    if (p.kind === "vendor") add(p, "Payment", p.no, "payments", [["creditors", p.party, +p.amount + tds], [p.acct || "bank-main", null, -p.amount], ["tds-payable", null, -tds]]);
    else { const c = payCalc(p); add(p, p.to === "cash" || p.to?.startsWith("bank") ? "Contra" : "Payment", p.no, "payments", [[p.to, p.toParty || null, c.tx], ["in-cgst", null, c.c], ["in-sgst", null, c.s], ["in-igst", null, c.i], [p.acct || "bank-main", null, -(c.gross - tds)], ["tds-payable", null, -tds]]); }
  }
  for (const j of S.journals || []) {
    if (!live(j) || j.date < from) continue;
    add(j, "Journal", j.no, "journals", (j.lines || []).map(l => [l.acct, l.party || null, (+l.dr || 0) - (+l.cr || 0)]));
  }
  for (const e of S.expenses || []) {
    if (!["Approved", "Reimbursed"].includes(e.status) || e.date < from) continue; const c = claimCalc(e);
    add(e, "Expense claim", e.no, "expenses", [[e.cat, null, c.tx], ["in-cgst", null, c.c], ["in-sgst", null, c.s], ["in-igst", null, c.i], ["reimb-payable", "u:" + e.by, -n2(+e.amount)]], `${e.byName || e.by}: ${e.desc || ""}`);
  }
  for (const r of S.payruns || []) {
    if (!["Approved", "Paid"].includes(r.status)) continue; const t = r.totals || {}, d = { ...r, date: r.postDate || (r.month + "-28") };
    if (d.date < from) continue;
    add(d, "Payroll", "Salary " + r.month, "payruns", [["salary", null, t.gross], ["pf-er", null, t.erPF], ["esi-er", null, t.erESI], ["pf-payable", null, -(t.eePF + t.erPF)], ["esi-payable", null, -(t.eeESI + t.erESI)], ["pt-payable", null, -t.pt], ["tds-payable", null, -t.tds], ["salary-advance", null, -t.adv], ["salary-payable", null, -t.net]], "Salary for " + r.month);
  }
  return P.sort((a, b) => (a.date + a.vno).localeCompare(b.date + b.vno));
}

/** Opening balances (as at books start). Dr +, Cr −. */
export function openings(S, ctx) {
  const o = {}; for (const a of S.accounts || []) if (+a.opening) o[a.id] = n2(+a.opening);
  let dr = 0, cr = 0, deb = 0, cre = 0;
  for (const p of S.parties || []) { const v = n2(+p.opening || 0); if (!v) continue; if (v > 0) deb += v; else cre += v; }
  if (deb) o["debtors"] = n2((o["debtors"] || 0) + deb); if (cre) o["creditors"] = n2((o["creditors"] || 0) + cre);
  for (const v of Object.values(o)) v > 0 ? dr += v : cr += v;
  const stock = openingStockValue(S); dr += stock;
  return { byAcct: o, stock, diff: n2(dr + cr) }; // diff ≠ 0 → opening balances don't tally
}
export const partyOpening = (S, id) => n2(+((S.parties || []).find(p => p.id === id) || {}).opening || 0);

/* Stock valuation (at purchase rate in Parts Master) */
export const stockQtyAt = (S, pid, date) => qtyAt(S, pid, null, date);
export const openingStockValue = S => n2((S.parts || []).reduce((a, p) => a + Math.max(0, (+p.opening || 0) + (+p.openProd || 0)) * (+p.buy || 0), 0));
export function stockValueAt(S, date) { const b = balances(S, date); return n2((S.parts || []).reduce((a, p) => a + Math.max(0, (b[p.id] || {}).total || 0) * (+p.buy || 0), 0)); }
const dayBefore = d => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };

/** Account balances over a range: opening (before from), dr, cr, closing */
export function trialBalance(S, ctx, from, to, P = postings(S, ctx)) {
  const op = openings(S, ctx).byAcct, t = {};
  const row = id => t[id] ||= { acct: id, open: op[id] || 0, dr: 0, cr: 0 };
  Object.keys(op).forEach(row);
  for (const e of P) { if (to && e.date > to) continue; const r = row(e.acct); if (from && e.date < from) r.open = n2(r.open + e.amt); else e.amt > 0 ? r.dr = n2(r.dr + e.amt) : r.cr = n2(r.cr - e.amt); }
  for (const r of Object.values(t)) r.close = n2(r.open + r.dr - r.cr);
  return Object.values(t);
}

/** Profit & loss for a period (trading account style with stock) */
export function profitLoss(S, ctx, from, to, P) {
  const accts = new Map(allAccounts(S).map(a => [a.id, a]));
  const tb = trialBalance(S, ctx, from, to, P), sec = { sales: [], dinc: [], iinc: [], purch: [], dexp: [], iexp: [] };
  for (const r of tb) {
    const a = accts.get(r.acct) || { name: r.acct, group: "Indirect Expenses" }, g = groupOf(a.group); const amt = n2(r.dr - r.cr);
    if (!amt || !"IE".includes(g[1])) continue;
    const k = a.group === "Sales Accounts" ? "sales" : a.group === "Purchase Accounts" ? "purch" : g[1] === "I" ? (g[2] === "direct" ? "dinc" : "iinc") : (g[2] === "direct" ? "dexp" : "iexp");
    sec[k].push({ acct: r.acct, name: a.name, amt: g[1] === "I" ? -amt : amt });
  }
  const sum = a => n2(a.reduce((s, x) => s + x.amt, 0));
  const openStock = from && from > ((S.settings || {}).booksFrom || "") ? stockValueAt(S, dayBefore(from)) : openingStockValue(S), closeStock = stockValueAt(S, to);
  const gross = n2(sum(sec.sales) + sum(sec.dinc) + closeStock - openStock - sum(sec.purch) - sum(sec.dexp));
  const net = n2(gross + sum(sec.iinc) - sum(sec.iexp));
  return { ...sec, openStock, closeStock, gross, net, totals: { sales: sum(sec.sales), purch: sum(sec.purch), dexp: sum(sec.dexp), dinc: sum(sec.dinc), iinc: sum(sec.iinc), iexp: sum(sec.iexp) } };
}

/** Balance sheet as on a date */
export function balanceSheet(S, ctx, asOn, P = postings(S, ctx)) {
  const accts = new Map(allAccounts(S).map(a => [a.id, a]));
  const tb = trialBalance(S, ctx, null, asOn, P), groups = {};
  for (const r of tb) {
    const a = accts.get(r.acct) || { name: r.acct, group: "Current Assets" }, g = groupOf(a.group);
    if (!"AL".includes(g[1]) || !r.close) continue;
    // Duties & Taxes / payables can flip sides; place by sign like Tally
    const side = r.close > 0 ? "A" : "L"; const k = side + "|" + a.group;
    (groups[k] ||= { side, group: a.group, rows: [] }).rows.push({ acct: r.acct, name: a.name, amt: Math.abs(r.close) });
  }
  const pl = profitLoss(S, ctx, (S.settings || {}).booksFrom, asOn, P);
  const stock = pl.closeStock, op = openings(S, ctx);
  const sumSide = s => n2(Object.values(groups).filter(g => g.side === s).reduce((a, g) => a + g.rows.reduce((b, r) => b + r.amt, 0), 0));
  // Assets − Liabilities = net profit + opening difference (proof in tests). Show the difference like Tally does.
  const assets = n2(sumSide("A") + stock), liab = n2(sumSide("L") + pl.net + op.diff);
  return { groups: Object.values(groups), stock, profit: pl.net, assets, liab, openingDiff: op.diff, openStock: op.stock };
}

/** Ledger statement for an account (optionally one party) */
export function ledger(S, ctx, acct, party, from, to, P = postings(S, ctx)) {
  let open = 0;
  if (party && ["debtors", "creditors"].includes(acct)) open = partyOpening(S, party);
  else if (!party) open = n2(+(((S.accounts || []).find(a => a.id === acct)) || {}).opening || 0) + (acct === "debtors" || acct === "creditors" ? openings(S, ctx).byAcct[acct] || 0 : 0);
  const rows = [];
  for (const e of P) {
    if (e.acct !== acct || (party && e.party !== party)) continue; if (to && e.date > to) continue;
    if (from && e.date < from) { open = n2(open + e.amt); continue; } rows.push(e);
  }
  let bal = open; for (const r of rows) r.bal = bal = n2(bal + r.amt);
  return { open, rows, close: bal };
}

/** Outstanding invoices & bills with allocations; party balances */
export function outstanding(S, ctx) {
  const inv = [], bills = [], paidInv = {}, paidBill = {};
  for (const r of S.receipts || []) if (live(r)) for (const a of r.alloc || []) paidInv[a.id] = n2((paidInv[a.id] || 0) + (+a.amt));
  for (const p of S.payments || []) if (live(p) && p.kind === "vendor") for (const a of p.alloc || []) paidBill[a.id] = n2((paidBill[a.id] || 0) + (+a.amt));
  for (const d of S.inv || []) if (live(d)) { const t = calc(d, ctx).total, due = n2(t - (paidInv[d.id] || 0)); inv.push({ doc: d, total: t, paid: paidInv[d.id] || 0, due }); }
  for (const b of S.bills || []) if (live(b)) { const t = billCalc(b, ctx).total, due = n2(t - (paidBill[b.id] || 0)); bills.push({ doc: b, total: t, paid: paidBill[b.id] || 0, due }); }
  return { inv, bills };
}
/** Party balances from the books (opening + all postings): { debtors: {pid: bal}, creditors: {pid: bal} }, Dr + */
export function partyBalances(S, ctx, P = postings(S, ctx), upto) {
  const out = { debtors: {}, creditors: {} };
  for (const p of S.parties || []) { const o = +p.opening || 0; if (o) out[o > 0 ? "debtors" : "creditors"][p.id] = o; }
  for (const e of P) if ((e.acct === "debtors" || e.acct === "creditors") && e.party && (!upto || e.date <= upto)) out[e.acct][e.party] = n2((out[e.acct][e.party] || 0) + e.amt);
  return out;
}
export const ageDays = (date, today) => Math.floor((Date.parse(today) - Date.parse(date)) / 864e5);
export const bucket = d => d <= 30 ? 0 : d <= 60 ? 1 : d <= 90 ? 2 : 3;

/** GST summary for returns (GSTR-1 B2B + HSN, GSTR-3B 3.1 & 4) */
export function gstSummary(S, ctx, from, to) {
  const b2b = [], hsn = {}, out = { tx: 0, c: 0, s: 0, i: 0 }, itc = { c: 0, s: 0, i: 0, import: 0 };
  for (const d of S.inv || []) {
    if (!live(d) || !inRange(d.date, from, to)) continue; const c = calc(d, ctx);
    b2b.push({ d, c }); out.tx += c.ass; out.c += c.cg; out.s += c.sg; out.i += c.ig;
    for (const l of c.lines) { const k = l.part.hsn + "|" + l.g; const h = hsn[k] ||= { hsn: l.part.hsn, desc: l.part.desc || "", uqc: l.part.uom || "NOS", rate: l.g, qty: 0, val: 0, tx: 0, c: 0, s: 0, i: 0 }; h.qty += +l.q; h.val += l.tot; h.tx += l.tx; h.c += l.c; h.s += l.s; h.i += l.i; }
    if (c.freight.tx) { const f = c.freight, h = hsn["996511|" + f.g] ||= { hsn: "996511", desc: "Freight charges", uqc: "OTH", rate: f.g, qty: 0, val: 0, tx: 0, c: 0, s: 0, i: 0 }; h.qty += 1; h.val += f.tot; h.tx += f.tx; h.c += f.c; h.s += f.s; h.i += f.i; }
  }
  const cdn = []; // GSTR-1 credit/debit notes (sales side); purchase-side notes adjust ITC
  for (const d of S.notes || []) {
    if (!live(d) || !inRange(d.date, from, to)) continue; const c = noteCalc(d, ctx), k = d.type === "DN" ? 1 : -1;
    if (d.side === "purchase") { itc.c -= k * c.cg; itc.s -= k * c.sg; itc.i -= k * c.ig; continue; }
    cdn.push({ d, c }); out.tx += k * c.ass; out.c += k * c.cg; out.s += k * c.sg; out.i += k * c.ig;
    for (const l of c.lines) { const h = hsn[l.part.hsn + "|" + l.g] ||= { hsn: l.part.hsn, desc: l.part.desc || "", uqc: l.part.uom || "NOS", rate: l.g, qty: 0, val: 0, tx: 0, c: 0, s: 0, i: 0 }; h.qty += k * l.q; h.val += k * l.tot; h.tx += k * l.tx; h.c += k * l.c; h.s += k * l.s; h.i += k * l.i; }
  }
  for (const b of S.bills || []) { if (!live(b) || !inRange(b.date, from, to)) continue; const c = billCalc(b, ctx); itc.c += c.cg; itc.s += c.sg; itc.i += c.ig; itc.import += c.cigst; }
  for (const p of S.payments || []) { if (!live(p) || p.kind === "vendor" || !inRange(p.date, from, to)) continue; const c = payCalc(p); itc.c += c.c; itc.s += c.s; itc.i += c.i; }
  for (const e of S.expenses || []) { if (!["Approved", "Reimbursed"].includes(e.status) || !inRange(e.date, from, to)) continue; const c = claimCalc(e); itc.c += c.c; itc.s += c.s; itc.i += c.i; }
  for (const o of [out, itc]) for (const k in o) o[k] = n2(o[k]);
  const itcI = n2(itc.i + itc.import);
  return { b2b, cdn, hsn: Object.values(hsn).map(h => { for (const k of ["val", "tx", "c", "s", "i"]) h[k] = n2(h[k]); return h; }), out, itc: { ...itc, iTotal: itcI }, net: { c: n2(out.c - itc.c), s: n2(out.s - itc.s), i: n2(out.i - itcI) } };
}
