// Party ledger: one customer's or vendor's account for a chosen period, plus overdue lists by payment terms.
// Customer side comes from the books (sales invoices, receipts, journals). Vendor side uses purchase bills and
// payments, and also counts goods receipts that have no purchase bill yet, so imports entered in Incoming show up.
import { postings, outstanding, partyOpening } from "./books-core.js";

let A, tab = "led", pid = "", rng = { from: "", to: "" }, asOn = "", kindF = "all";

export function init(app) {
  A = app;
  const view = { k: "pledger", t: "Party ledger & overdue", g: "Operations", need: "parties" };
  const i = A.VIEWS.findIndex(v => v.k === "parties"); i >= 0 ? A.VIEWS.splice(i + 1, 0, view) : A.VIEWS.push(view);
  A.R.pledger = viewLedger;
  Object.assign(A.fns, {
    pltab: k => { tab = k; A.render(); },
    plopen: id => { pid = id || ""; tab = "led"; location.hash = "pledger"; A.render(); },
    plgo: () => { rng.from = A.$("#plF").value; rng.to = A.$("#plT").value; asOn = A.$("#plT").value || asOn; A.render(); },
    plason: () => { asOn = A.$("#plD").value; A.render(); },
    plkind: k => { kindF = k; A.render(); },
    plcsv: () => A.save(`STMD_${tab === "led" && pid ? "ledger_" + (A.PT(pid).name || "party").replace(/\W+/g, "_") : tab}_${A.today()}.csv`, tableCsv(A.$("#plrep table"))),
    plprint: () => printRep()
  });
  document.addEventListener("change", e => { if (e.target.id === "plP") { pid = e.target.value; A.render(); } });
}

/* ---------- helpers ---------- */
const fyStart = d => { const y = +d.slice(0, 4), m = +d.slice(5, 7); return (m >= 4 ? y : y - 1) + "-04-01"; };
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const n2 = v => Math.round((+v || 0) * 100) / 100;
const amt = v => `${A.inr(Math.abs(v))}${v < -0.004 ? " Cr" : v > 0.004 ? " Dr" : ""}`;
/** Payment terms text → days. "30 days", "45", "Net 60" → number; "Advance", "Immediate", "Cash" → 0; blank → null. */
export const termDays = t => { t = String(t || "").trim(); if (!t) return null; const m = /(\d+)/.exec(t); if (m) return +m[1]; return /adv|immed|cash|due on|on receipt|against/i.test(t) ? 0 : null; };
const isCust = p => p && p.type !== "Vendor";
const isVend = p => p && (p.type === "Vendor" || p.type === "Both");
const booksFrom = () => (A.S.settings || {}).booksFrom || "2000-01-01";

/** Value we owe for a goods receipt that has no purchase bill: imports at invoice value; domestic purchases plus GST. */
const grnValue = g => n2(g.lines.reduce((a, l) => { const v = (+l.q || 0) * (+l.r || 0); return a + (g.kind === "Import" ? v : v * (1 + (+(A.P(l.p).gst ?? 18) || 0) / 100)); }, 0));
const unbilledGrns = () => { const billed = new Set(A.S.bills.filter(b => A.live(b) && b.grn).map(b => b.grn)); return A.S.grn.filter(g => !billed.has(g.id) && g.date >= booksFrom()); };

let cache = null; // rebuilt on every render of this page
function base() {
  if (cache) return cache;
  const P = postings(A.S, A.CTX).filter(e => (e.acct === "debtors" || e.acct === "creditors") && e.party);
  for (const g of unbilledGrns()) P.push({ date: g.date, vt: g.kind === "Import" ? "Import receipt" : "Goods receipt", vno: g.no, src: "grn", id: g.id, acct: "creditors", party: g.party, amt: -grnValue(g), nar: "Vendor invoice " + (g.ref || "") });
  P.sort((a, b) => (a.date + a.vno).localeCompare(b.date + b.vno));
  return cache = { P, os: outstanding(A.S, A.CTX) };
}
const docRef = e => { const d = e.src && A.S[e.src] ? A.S[e.src].find(x => x.id === e.id) : null; return d ? (e.src === "inv" ? d.ref : e.src === "bills" ? d.billNo || d.ref : d.ref) || "" : ""; };
const termsOf = (doc, side) => { const pt = A.PT(doc.party); return side === "rec" ? (doc.payTerms || pt.terms || "") : (doc.terms || pt.terms || ""); };

/**
 * Open items for one side ("rec" = customer owes us, "pay" = we owe vendor) as on a date.
 * Payments matched to an invoice in Money in / Money out are used first; anything else paid is set against the oldest items.
 */
function openItems(side, upto) {
  const B = base(), out = {};
  const docs = side === "rec"
    ? B.os.inv.filter(x => x.doc.date <= upto && x.doc.date >= booksFrom()).map(x => ({ src: "inv", doc: x.doc, total: x.total }))
    : [...B.os.bills.filter(x => x.doc.date <= upto && x.doc.date >= booksFrom()).map(x => ({ src: "bills", doc: x.doc, total: x.total })), ...unbilledGrns().filter(g => g.date <= upto).map(g => ({ src: "grn", doc: g, total: grnValue(g) }))];
  const alloc = {};
  if (side === "rec") { for (const r of A.S.receipts) if (A.live(r) && r.date <= upto) for (const a of r.alloc || []) alloc[a.id] = (alloc[a.id] || 0) + (+a.amt || 0); }
  else { for (const p of A.S.payments) if (A.live(p) && p.kind === "vendor" && p.date <= upto) for (const a of p.alloc || []) alloc[a.id] = (alloc[a.id] || 0) + (+a.amt || 0); }
  for (const d of docs) { const pid = d.doc.party; (out[pid] ||= { items: [] }).items.push({ ...d, due: n2(d.total - (alloc[d.doc.id] || 0)) }); }
  const acct = side === "rec" ? "debtors" : "creditors", bal = {};
  for (const p of A.S.parties) { const o = partyOpening(A.S, p.id); if ((side === "rec" && o > 0) || (side === "pay" && o < 0)) bal[p.id] = o; }
  for (const e of B.P) if (e.acct === acct && e.date <= upto) bal[e.party] = n2((bal[e.party] || 0) + e.amt);
  for (const [id, b0] of Object.entries(bal)) out[id] ||= { items: [] };
  for (const [id, o] of Object.entries(out)) {
    o.items.sort((a, b) => (a.doc.date + a.doc.no).localeCompare(b.doc.date + b.doc.no));
    const owed = side === "rec" ? (bal[id] || 0) : -(bal[id] || 0), sum = o.items.reduce((a, x) => a + Math.max(0, x.due), 0);
    let extra = n2(sum - owed); // paid but not matched to a document → knock off oldest first
    for (const it of o.items) { if (extra <= 0.005) break; const k = Math.min(Math.max(0, it.due), extra); it.due = n2(it.due - k); extra = n2(extra - k); }
    if (extra < -0.5) o.items.unshift({ src: "open", doc: { id: "open-" + id, no: "Opening / other", date: booksFrom() === "2000-01-01" ? "" : booksFrom(), party: id }, total: -extra, due: -extra });
    o.owed = n2(owed);
    for (const it of o.items) {
      const days = termDays(termsOf(it.doc, side)); it.days = days;
      it.dueDate = it.doc.date ? addDays(it.doc.date, days ?? 0) : "";
      it.late = it.due > 0.5 && it.dueDate && it.dueDate < upto ? daysBetween(it.dueDate, upto) : 0;
    }
  }
  return out;
}

/* ---------- views ---------- */
function viewLedger() {
  cache = null;
  const T = [["led", "Party ledger"], ["rec", "Overdue from customers"], ["pay", "Overdue to vendors"]];
  const tabs = `<div class="dtabs scroll" role="tablist" style="margin-bottom:10px">${T.map(([k, l]) => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}" data-fn="pltab" data-arg="${k}">${l}</button>`).join("")}</div>`;
  const tools = `<button class="btn" data-fn="plcsv">Download CSV</button><button class="btn" data-fn="plprint">Print / PDF</button>`;
  if (tab === "led") return A.head("Party ledger", "Every invoice, bill, goods receipt, payment and journal for one customer or vendor, with a running balance. Dr = they owe us, Cr = we owe them.", (pid ? "" : A.search("Search party…")) + tools) + tabs + ledgerBody();
  if (!asOn) asOn = A.today();
  return A.head(tab === "rec" ? "Overdue from customers" : "Overdue to vendors", "Due date = document date + payment terms (from the invoice, or else from the party). Set terms in Customers & Vendors, e.g. “30 days”.", A.search("Search party…") + tools) + tabs + overdueBody(tab);
}

function ledgerBody() {
  if (!pid) return partyList();
  const pt = A.PT(pid), to = rng.to || A.today(), from = rng.from || fyStart(to);
  let open = partyOpening(A.S, pid); const rows = [];
  for (const e of base().P) { if (e.party !== pid || e.date > to) continue; if (e.date < from) { open = n2(open + e.amt); continue; } rows.push(e); }
  let bal = open, dr = 0, cr = 0; for (const r of rows) { r.bal = bal = n2(bal + r.amt); r.amt > 0 ? dr += r.amt : cr -= r.amt; }
  const st = {}, today = A.today(), sides = [isCust(pt) && "rec", isVend(pt) && "pay"].filter(Boolean); let over = 0, notDue = 0;
  for (const s of sides) { const o = openItems(s, today)[pid]; if (o) for (const it of o.items) { st[it.doc.id] = it; if (it.late) over += it.due; else notDue += Math.max(0, it.due); } }
  const status = e => { const it = st[e.id]; if (!it || !["inv", "bills", "grn"].includes(e.src)) return ""; if (it.due <= 0.5) return A.chip("Paid");
    return `${it.late ? `<span class="chip bad">Overdue ${it.late} d</span>` : `<span class="chip">Due ${A.dmy(it.dueDate)}</span>`}<span class="sub">₹${A.inr(it.due)} pending</span>`; };
  const terms = pt.terms || "";
  const party = `<select id="plP" aria-label="Party">${A.S.parties.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => `<option value="${A.esc(p.id)}" ${p.id === pid ? "selected" : ""}>${A.esc(p.name)} · ${A.esc(p.type)}</option>`).join("")}</select>`;
  return `<div class="tools" style="margin-bottom:12px;flex-wrap:wrap"><button class="btn sm" data-fn="plopen" data-arg="">← All parties</button><div style="min-width:280px;flex:1">${party}</div><label class="rl">From <input type="date" id="plF" value="${from}"></label><label class="rl">To <input type="date" id="plT" value="${to}"></label><button class="btn sm pri" data-fn="plgo">Show</button></div>
  <div class="kpis" style="margin-bottom:12px">${kpi("Opening " + A.dmy(from), amt(open))}${kpi("Debit", "₹" + A.inr(dr))}${kpi("Credit", "₹" + A.inr(cr))}${kpi("Closing " + A.dmy(to), amt(bal))}${kpi("Overdue today", "₹" + A.inr(over), over > 0.5)}${kpi("Payment terms", terms ? A.esc(terms) : '<span class="chip warn">Not set</span>')}</div>
  <div class="sheet scroll" id="plrep"><h3 class="ponly" style="display:none">${A.esc(pt.name)} · ${A.dmy(from)} to ${A.dmy(to)}</h3><table class="stack"><thead><tr><th>Date</th><th>Type</th><th>Voucher</th><th>Reference</th><th class="num">Debit ₹</th><th class="num">Credit ₹</th><th class="num">Balance</th><th>Due / status</th></tr></thead><tbody>
  <tr><td>${A.dmy(from)}</td><td>Opening balance</td><td></td><td></td><td class="num"></td><td class="num"></td><td class="num"><b>${amt(open)}</b></td><td></td></tr>
  ${rows.map(e => `<tr><td>${A.dmy(e.date)}</td><td>${A.esc(e.vt)}</td><td><b>${A.esc(e.vno)}</b></td><td>${A.esc(docRef(e) || (e.src === "inv" ? "" : e.nar))}</td><td class="num">${e.amt > 0 ? A.inr(e.amt) : ""}</td><td class="num">${e.amt < 0 ? A.inr(-e.amt) : ""}</td><td class="num">${amt(e.bal)}</td><td>${status(e)}</td></tr>`).join("")}
  <tr><td>${A.dmy(to)}</td><td><b>Closing balance</b></td><td></td><td></td><td class="num"><b>${A.inr(dr)}</b></td><td class="num"><b>${A.inr(cr)}</b></td><td class="num"><b>${amt(bal)}</b></td><td></td></tr></tbody></table></div>`;
}
const kpi = (l, v, bad) => `<div class="kpi"><span>${A.esc(l)}</span><b${bad ? ' style="color:var(--bad)"' : ""}>${v}</b></div>`;

function partyList() {
  const today = A.today(), rec = openItems("rec", today), pay = openItems("pay", today);
  const rows = A.S.parties.filter(p => (kindF === "all" || (kindF === "c" ? isCust(p) : isVend(p))) && A.match(p.name, p.gstin, p.city, p.type)).map(p => {
    const r = rec[p.id], v = pay[p.id], sum = o => o ? o.items.reduce((a, x) => a + (x.late ? x.due : 0), 0) : 0;
    return { p, recv: r ? r.owed : 0, payb: v ? v.owed : 0, over: sum(r), overP: sum(v) };
  }).sort((a, b) => (b.over + b.overP) - (a.over + a.overP) || Math.abs(b.recv) + Math.abs(b.payb) - Math.abs(a.recv) - Math.abs(a.payb) || a.p.name.localeCompare(b.p.name));
  const f = (k, l) => `<button class="btn sm ${kindF === k ? "pri" : ""}" data-fn="plkind" data-arg="${k}">${l}</button>`;
  const c = v => Math.abs(v) > 0.5 ? A.inr(v) : "–";
  return `<div class="tools" style="margin-bottom:10px">${f("all", "All")}${f("c", "Customers")}${f("v", "Vendors")}</div><div class="sheet scroll" id="plrep"><table class="stack"><thead><tr><th>Party</th><th>Type</th><th>Payment terms</th><th class="num">They owe us ₹</th><th class="num">Overdue from them ₹</th><th class="num">We owe them ₹</th><th class="num">Overdue to them ₹</th><th></th></tr></thead><tbody>${rows.map(x => `<tr><td><b>${A.esc(x.p.name)}</b></td><td>${A.chip(x.p.type === "Both" ? "Customer & vendor" : x.p.type)}</td><td>${x.p.terms ? A.esc(x.p.terms) : '<span class="sub">Not set</span>'}</td><td class="num">${isCust(x.p) ? c(x.recv) : ""}</td><td class="num">${x.over > 0.5 ? `<span class="chip bad">${A.inr(x.over)}</span>` : isCust(x.p) ? "–" : ""}</td><td class="num">${isVend(x.p) ? c(x.payb) : ""}</td><td class="num">${x.overP > 0.5 ? `<span class="chip bad">${A.inr(x.overP)}</span>` : isVend(x.p) ? "–" : ""}</td><td class="num"><button class="btn sm" data-fn="plopen" data-arg="${A.esc(x.p.id)}">Ledger</button></td></tr>`).join("") || A.emptyRow(8, "No parties match.")}</tbody></table></div>`;
}

function overdueBody(side) {
  const O = openItems(side, asOn), list = [];
  for (const [id, o] of Object.entries(O)) for (const it of o.items) if (it.late) list.push({ id, ...it });
  const rows = list.filter(x => A.match(A.PT(x.id).name, x.doc.no, x.doc.ref)).sort((a, b) => A.PT(a.id).name.localeCompare(A.PT(b.id).name) || a.dueDate.localeCompare(b.dueDate));
  const by = {}; rows.forEach(x => (by[x.id] ||= []).push(x));
  const noTerms = rows.filter(x => x.days == null).length, tot = rows.reduce((a, x) => a + x.due, 0);
  const bk = [0, 0, 0, 0]; rows.forEach(x => bk[x.late <= 30 ? 0 : x.late <= 60 ? 1 : x.late <= 90 ? 2 : 3] += x.due);
  const type = x => ({ inv: "Invoice", bills: "Bill", grn: x.doc.kind === "Import" ? "Import" : "Goods receipt", open: "Opening" })[x.src] || x.src;
  return `<div class="tools" style="margin-bottom:10px;flex-wrap:wrap"><label class="rl">As on <input type="date" id="plD" value="${asOn}"></label><button class="btn sm pri" data-fn="plason">Show</button></div>
  <div class="kpis" style="margin-bottom:12px">${kpi("Total overdue", "₹" + A.inr(tot), tot > 0.5)}${kpi("1–30 days late", "₹" + A.inr(bk[0]))}${kpi("31–60 days", "₹" + A.inr(bk[1]))}${kpi("61–90 days", "₹" + A.inr(bk[2]))}${kpi("Over 90 days", "₹" + A.inr(bk[3]))}${kpi(side === "rec" ? "Customers" : "Vendors", Object.keys(by).length)}</div>
  ${noTerms ? `<p class="note"><span class="chip warn">${noTerms} without payment terms</span> These are treated as due on the document date. Add terms to the party in Customers & Vendors.</p>` : ""}
  <div class="sheet scroll" id="plrep"><table class="stack"><thead><tr><th>${side === "rec" ? "Customer" : "Vendor"}</th><th>Document</th><th>Date</th><th>Terms</th><th>Due date</th><th class="num">Days late</th><th class="num">Amount ₹</th><th class="num">Pending ₹</th><th></th></tr></thead><tbody>
  ${Object.entries(by).map(([id, xs]) => xs.map((x, i) => `<tr><td>${i ? "" : `<b>${A.esc(A.PT(id).name)}</b>`}</td><td><b>${A.esc(x.doc.no)}</b><span class="sub">${type(x)}${x.doc.ref ? " · " + A.esc(x.doc.ref) : ""}</span></td><td>${x.doc.date ? A.dmy(x.doc.date) : ""}</td><td>${x.days == null ? '<span class="sub">Not set</span>' : x.days + " days"}</td><td>${x.dueDate ? A.dmy(x.dueDate) : ""}</td><td class="num"><span class="chip ${x.late > 90 ? "bad" : "warn"}">${x.late}</span></td><td class="num">${A.inr(x.total)}</td><td class="num"><b>${A.inr(x.due)}</b></td><td class="num">${i ? "" : `<button class="btn sm" data-fn="plopen" data-arg="${A.esc(id)}">Ledger</button>`}</td></tr>`).join("") + (xs.length > 1 ? `<tr><td></td><td colspan="6"><span class="sub">${A.esc(A.PT(id).name)} total</span></td><td class="num"><b>${A.inr(xs.reduce((a, x) => a + x.due, 0))}</b></td><td></td></tr>` : "")).join("") || A.emptyRow(9, "Nothing overdue on this date.")}
  ${rows.length ? `<tr><td><b>Total</b></td><td colspan="6"></td><td class="num"><b>${A.inr(tot)}</b></td><td></td></tr>` : ""}</tbody></table></div>`;
}

/* ---------- export ---------- */
function tableCsv(t) { if (!t) return ""; return [...t.querySelectorAll("tr")].map(tr => [...tr.cells].filter(c => !c.querySelector("button")).map(c => { const v = c.textContent.trim().replace(/\s+/g, " "); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(",")).join("\n"); }
function printRep() {
  const el = A.$("#plrep"); if (!el) return; const title = (pid && tab === "led" ? A.PT(pid).name + " — ledger" : document.querySelector("main h1")?.textContent) || "Ledger";
  const kp = document.querySelector("main .kpis")?.outerHTML || "";
  A.printHTML(`<!DOCTYPE html><html><meta charset="utf-8"><title>${A.esc(title)}</title><style>body{font:12px Arial;margin:20px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}.num{text-align:right}button{display:none}.sub{display:block;color:#666;font-size:11px}.chip{font-size:11px}.kpis{display:flex;gap:18px;flex-wrap:wrap;margin:8px 0 14px}.kpi span{display:block;color:#666;font-size:11px}h3.ponly{display:block!important}</style><h2 style="margin:0">${A.esc(A.CO?.name || "STMD Semiconductor Pvt Ltd")}</h2><h3 style="margin:4px 0">${A.esc(title)}</h3>${kp}${el.innerHTML}`);
}
