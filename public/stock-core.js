// Location-aware stock. Every stock movement in the app becomes a row here; all stock figures come from these rows.
//   MAIN = main store (billing), PROD = production store, SMT = material lying with SMT vendors,
//   REJ = rejected finished goods from production, RET = failed units returned from the market awaiting repair.
//   REJ and RET are kept apart: not billable and not counted in good stock or stock value.
export const LOCS = { MAIN: "Main store", PROD: "Production store", SMT: "At SMT vendor", REJ: "Rejected", RET: "Market returns" };
export const APART = new Set(["REJ", "RET"]);

/** Market return (RMA) arithmetic. Each failed unit is either repaired and sent back, repaired into the main store or
 *  scrapped; separately, the customer is made good by a repaired unit sent back or a replacement from fresh stock. */
export function rmaStatus(d) {
  const t = { back: 0, stock: 0, scrap: 0, replace: 0 }; for (const o of d.outs || []) t[o.type] = (t[o.type] || 0) + (+o.qty || 0);
  const qty = +d.qty || 0, atRepair = qty - t.back - t.stock - t.scrap, owed = qty - t.back - t.replace;
  return { ...t, qty, atRepair, owed, closed: d.status === "Cancelled" || (atRepair <= 0 && owed <= 0) };
}
const live = d => d.status !== "Cancelled";
let cache = { v: null, M: null };

/** SMT order arithmetic: what was sent, used, received and is still with the vendor */
export function smtStatus(o) {
  const rec = (o.receipts || []).reduce((a, r) => a + (+r.qty || 0), 0);
  const lines = (o.lines || []).map(l => { const used = +l.per * rec, left = (+l.sent || 0) - used; return { ...l, used, left }; });
  return { rec, pending: Math.max(0, (+o.qty || 0) - rec), lines, closed: !!o.closed };
}

export function moves(S) {
  if (S._v != null && cache.v === S._v && cache.S === S) return cache.M;
  const M = [], add = (date, p, loc, q, src, id, no, what) => { if (p && +q) M.push({ date: date || "", p, loc, q: +q, src, id, no, what }); };
  for (const p of S.parts || []) { add("", p.id, "MAIN", p.opening, "open", p.id, "Opening", "Opening stock"); add("", p.id, "PROD", p.openProd, "open", p.id, "Opening", "Opening (production store)"); }
  for (const g of S.grn || []) for (const l of g.lines || []) add(g.date, l.p, g.loc || "MAIN", l.q, "grn", g.id, g.no, "Received");
  for (const v of S.inv || []) if (live(v)) for (const l of v.lines || []) add(v.date, l.p, "MAIN", -l.q, "inv", v.id, v.no, "Invoiced");
  // credit note for goods a customer sent back → main store; debit note for goods returned to a vendor ← main store
  for (const n of S.notes || []) if (live(n) && n.stock === "yes") for (const l of n.lines || []) {
    if (n.side !== "purchase" && n.type !== "DN") add(n.date, l.p, "MAIN", l.q, "notes", n.id, n.no, "Returned by customer (credit note)");
    if (n.side === "purchase" && n.type === "DN") add(n.date, l.p, "MAIN", -l.q, "notes", n.id, n.no, "Returned to vendor (debit note)");
  }
  for (const x of S.xfer || []) if (live(x)) for (const l of x.lines || []) { add(x.date, l.p, x.from, -l.q, "xfer", x.id, x.no, "Transfer to " + (LOCS[x.to] || x.to)); add(x.date, l.p, x.to, l.q, "xfer", x.id, x.no, "Transfer from " + (LOCS[x.from] || x.from)); }
  for (const o of S.smt || []) {
    if (!live(o) || o.status === "Draft") continue; const st = smtStatus(o), from = o.from || "PROD";
    for (const l of o.lines || []) { add(o.date, l.p, from, -l.sent, "smt", o.id, o.no, "Sent for SMT"); add(o.date, l.p, "SMT", l.sent, "smt", o.id, o.no, "With SMT vendor"); }
    for (const r of o.receipts || []) { add(r.date, o.board, "PROD", r.qty, "smt", o.id, o.no, "Patch boards received"); for (const l of o.lines || []) add(r.date, l.p, "SMT", -(+l.per * +r.qty), "smt", o.id, o.no, "Used by SMT vendor"); }
    if (o.closed) for (const l of st.lines) if (Math.abs(l.left) > 1e-9) { add(o.closedOn, l.p, "SMT", -l.left, "smt", o.id, o.no, o.closeMode === "return" ? "Returned by SMT vendor" : "SMT wastage written off"); if (o.closeMode === "return") add(o.closedOn, l.p, from, l.left, "smt", o.id, o.no, "Returned from SMT"); }
  }
  for (const m of S.prod || []) if (m.status === "Completed") {
    const d = m.doneDate || m.date; add(d, m.fg, m.to || "MAIN", m.made, "prod", m.id, m.no, "Produced"); add(d, m.fg, "REJ", m.rejected, "prod", m.id, m.no, "Rejected in production");
    for (const l of m.used || []) add(d, l.p, m.from || "PROD", -l.q, "prod", m.id, m.no, "Used in production");
  }
  for (const r of S.rma || []) {
    if (!live(r)) continue; add(r.date, r.fg, "RET", r.qty, "rma", r.id, r.no, "Market return received");
    for (const i of r.issues || []) for (const l of i.lines || []) add(i.date, l.p, i.from || "PROD", -l.q, "rma", r.id, r.no, "Issued for repair");
    for (const o of r.outs || []) {
      if (o.type === "back") add(o.date, r.fg, "RET", -o.qty, "rma", r.id, r.no, "Repaired, sent back to customer");
      if (o.type === "stock") { add(o.date, r.fg, "RET", -o.qty, "rma", r.id, r.no, "Repaired, moved to main store"); add(o.date, r.fg, "MAIN", o.qty, "rma", r.id, r.no, "Repaired unit from market return"); }
      if (o.type === "scrap") add(o.date, r.fg, "RET", -o.qty, "rma", r.id, r.no, "Market return scrapped");
      if (o.type === "replace") add(o.date, r.fg, "MAIN", -o.qty, "rma", r.id, r.no, "Replacement issued to customer");
    }
  }
  M.sort((a, b) => a.date.localeCompare(b.date) || b.q - a.q);
  cache = { v: S._v, S, M }; return M;
}
/** qty of a part at a location (or all good stock, i.e. every location except Rejected, when loc is falsy), optionally up to a date */
export function qtyAt(S, pid, loc, upto) {
  let q = 0; for (const m of moves(S)) if (m.p === pid && (loc ? m.loc === loc : !APART.has(m.loc)) && (!upto || m.date <= upto)) q += m.q; return Math.round(q * 1e4) / 1e4;
}
/** all balances at once: { pid: { MAIN, PROD, SMT, REJ, RET, total } }. total is good stock only (Rejected and Market returns are left out). */
export function balances(S, upto) {
  const b = {}; for (const m of moves(S)) { if (upto && m.date > upto) continue; const r = b[m.p] ||= { MAIN: 0, PROD: 0, SMT: 0, REJ: 0, RET: 0, total: 0 }; r[m.loc] = (r[m.loc] || 0) + m.q; if (!APART.has(m.loc)) r.total += m.q; }
  return b;
}
