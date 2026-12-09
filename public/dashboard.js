// Interactive dashboard: clickable tiles and tabs for month sales, stock, purchase orders, purchase bills, ledger and statements.
import { allAccounts, ledger, outstanding, partyBalances, ageDays, billCalc } from "./books-core.js";

let A, tab = "", selMonth = "", stockQ = "", stockF = "all", selPart = "", led = { acct: "bank-main", party: "", month: "" }, stmtParty = "";
export function init(app) {
  A = app;
  A.R.dash = viewDash;
  const d = A.VIEWS.find(v => v.k === "dash"); if (d) { d.need = null; d.t = "Dashboard"; }
  Object.assign(A.fns, {
    dtab: t => { tab = t; A.render(); }, dmon: m => { selMonth = m; tab = "sales"; A.render(); }, dpart: id => { selPart = id; tab = "stock"; A.render(); },
    dsf: f => { stockF = f; A.render(); }, openInv: id => editDoc("inv", id), openPo: id => editDoc("po", id)
  });
  document.addEventListener("input", e => { if (e.target.id === "dq") { stockQ = e.target.value; const p = e.target.selectionStart; A.render(); const n = A.$("#dq"); if (n) { n.focus(); n.setSelectionRange(p, p); } } });
  document.addEventListener("change", e => {
    if (e.target.id === "dla") { led = { ...led, acct: e.target.value, party: "" }; A.render(); }
    if (e.target.id === "dlp") { led.party = e.target.value; A.render(); }
    if (e.target.id === "dlm") { led.month = e.target.value; A.render(); }
    if (e.target.id === "dsp") { stmtParty = e.target.value; A.render(); }
  });
}
const editDoc = (c, id) => { const b = document.createElement("button"); b.dataset.edit = c; b.dataset.id = id; document.body.appendChild(b); b.click(); b.remove(); };
const books = () => ["admin", "accounts"].includes(A.me().role);
const TABS = () => [
  ["sales", "Month sales", A.canR("inv")], ["stock", "Stock", A.canR("parts")], ["po", "Purchase orders", A.canR("po")],
  ["bills", "Purchase bills", A.canR("bills")], ["ledger", "Ledger", books()], ["stmt", "Statement", A.canR("receipts") || A.canR("bills")]
].filter(t => t[2]);
const months12 = () => { const out = [], d = new Date(); d.setDate(1); for (let i = 11; i >= 0; i--) { const x = new Date(d.getFullYear(), d.getMonth() - i, 1); out.push(x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0")); } return out; };
const mLabel = m => new Date(m + "-01T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
const live = A_ => A_.status !== "Cancelled";
const money = v => `<bdi title="₹${A.inr(v)}">₹${A.inrK(v)}</bdi>`;
const short = v => !v ? "" : v >= 1e7 ? (v / 1e7).toFixed(2) + "Cr" : v >= 1e5 ? (v / 1e5).toFixed(1) + "L" : v >= 1e3 ? Math.round(v / 1e3) + "k" : String(Math.round(v));

function viewDash() {
  const S = A.S, t = A.today(), mon = t.slice(0, 7), tabs = TABS(); if (!tabs.some(x => x[0] === tab)) tab = tabs[0]?.[0] || "";
  const tiles = [];
  if (A.canR("parts")) { const B = A.balances(S), v = S.parts.reduce((a, p) => a + Math.max(0, (B[p.id] || {}).total || 0) * (+p.buy || 0), 0), low = S.parts.filter(p => +p.reorder && A.stockOf(p.id) <= +p.reorder).length;
    tiles.push(["stock", "Stock value (at cost)", money(v), `${S.parts.length} parts · ${low} at reorder level`]); }
  if (A.canR("inv")) { const inv = S.inv.filter(v => live(v) && v.date.startsWith(mon)), tot = inv.reduce((a, v) => a + A.calc(v).ass, 0);
    tiles.push(["sales", "Sales this month (before GST)", money(tot), `${inv.length} invoices · ${S.inv.filter(v => live(v) && !v.irn).length} without IRN`]); }
  if (A.canR("po")) { const open = S.po.filter(p => ["Open", "Partial"].includes(A.poStatus(p))); tiles.push(["po", "Open purchase orders", money(open.reduce((a, p) => a + A.docVal(p), 0)), `${open.length} awaiting goods · ${open.filter(p => p.due && p.due < t).length} late`]); }
  if (A.canR("bills")) { const os = outstanding(S, A.CTX).bills.filter(x => x.due > 0.5); tiles.push(["bills", "Purchase bills unpaid", money(os.reduce((a, x) => a + x.due, 0)), `${os.length} bills · ${os.filter(x => x.doc.due && x.doc.due < t).length} overdue`]); }
  if (A.canR("receipts")) { const pb = partyBalances(S, A.CTX); tiles.push(["stmt", "To receive from customers", money(Object.values(pb.debtors).reduce((a, v) => a + Math.max(0, v), 0)), "Open a customer statement"]); }
  if (books()) { const b = allAccounts(S).filter(a => ["Bank Accounts", "Cash-in-Hand"].includes(a.group)).reduce((s, a) => s + ledger(S, A.CTX, a.id, "", null, null).close, 0); tiles.push(["ledger", "Cash & bank", money(b), "Open any ledger"]); }
  if (A.canR("prod")) { const pl = S.prod.filter(m => m.status === "Planned"); tiles.push([null, "Production planned", A.qty(pl.reduce((a, m) => a + (+m.qty || 0), 0)) + " units", `${pl.length} orders · <a href="#prod">open</a>`]); }
  const quick = [A.canW("grn") && `<a class="btn" href="#grn">Receive goods</a>`, A.canW("prod") && `<a class="btn" href="#prod">Production</a>`, A.canW("inv") && `<a class="btn pri" href="#inv">New invoice</a>`].filter(Boolean).join("");
  const body = { sales: pSales, stock: pStock, po: pPO, bills: pBills, ledger: pLedger, stmt: pStmt }[tab];
  return A.head(`Good ${new Date().getHours() < 12 ? "morning" : new Date().getHours() < 17 ? "afternoon" : "evening"}, ${A.esc((A.me().name || "").split(" ")[0])}`, `${new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · FY ${A.fy(t)}`, quick) +
    `<div class="kpis">${tiles.map(([k, l, v, s]) => k ? `<button class="kpi tile ${k === tab ? "on" : ""}" data-fn="dtab" data-arg="${k}"><span>${l}</span><b>${v}</b><small>${s}</small></button>` : `<div class="kpi"><span>${l}</span><b>${v}</b><small>${s}</small></div>`).join("")}</div>` +
    (tabs.length ? `<div class="sheet"><div class="dtabs scroll" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}" data-fn="dtab" data-arg="${k}">${l}</button>`).join("")}</div><div class="dbody">${body ? body() : ""}</div></div>` : `<div class="empty">Use the menu to open your claims.</div>`);
}

/* ---- month sales ---- */
function pSales() {
  const ms = months12(); if (!selMonth || !ms.includes(selMonth)) selMonth = ms[ms.length - 1];
  const inv = A.S.inv.filter(live), byM = Object.fromEntries(ms.map(m => [m, 0]));
  inv.forEach(v => { const m = v.date.slice(0, 7); if (m in byM) byM[m] += A.calc(v).ass; });
  const max = Math.max(1, ...Object.values(byM)), list = inv.filter(v => v.date.startsWith(selMonth)).sort((a, b) => b.date.localeCompare(a.date));
  const cust = {}, parts = {}, cat = {}; let tx = 0, tax = 0;
  list.forEach(v => { const c = A.calc(v); tx += c.ass; tax += c.cg + c.sg + c.ig; cust[v.party] = (cust[v.party] || 0) + c.ass; c.lines.forEach(l => { parts[l.p] = (parts[l.p] || 0) + l.tx; const k = l.part.kind === "Finished" ? (l.part.cat || "Own products") : "Traded components"; cat[k] = (cat[k] || 0) + l.tx; }); });
  const top = (o, n, name) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `<div class="hb"><span>${A.esc(name(k))}</span><i style="width:${v / Math.max(1, ...Object.values(o)) * 100}%"></i><b>₹${A.inr(v)}</b></div>`).join("") || '<p class="note">No sales.</p>';
  return `<p class="note" style="margin-top:0">Taxable sales by month — click a bar to see that month.</p>
    <div class="bars">${ms.map(m => `<button class="bar ${m === selMonth ? "on" : ""}" data-fn="dmon" data-arg="${m}" aria-label="${mLabel(m)}: ₹${A.inr(byM[m])}"><small>${short(byM[m])}</small><i style="height:${Math.max(2, byM[m] / max * 140)}px"></i><span>${mLabel(m)}</span></button>`).join("")}</div>
    <div class="grid3"><div><h3>${new Date(selMonth + "-01T00:00:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</h3><p class="big">₹${A.inr(tx)}</p><p class="note">${list.length} invoices · GST ₹${A.inr(tax)} · total ₹${A.inr(tx + tax)}</p>${top(cat, 6, k => k)}</div>
    <div><h3>Top customers</h3>${top(cust, 6, k => A.PT(k).name || "?")}</div><div><h3>Top items</h3>${top(parts, 6, k => A.P(k).code || "?")}</div></div>
    <div class="scroll"><table class="stack"><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th class="num">Value ₹</th><th>IRN</th></tr></thead><tbody>${list.slice(0, 50).map(v => `<tr><td><button class="lnk2" data-fn="openInv" data-arg="${A.esc(v.id)}">${A.esc(v.no)}</button></td><td>${A.dmy(v.date)}</td><td>${A.esc(A.PT(v.party).name)}</td><td class="num">${A.inr(A.calc(v).total)}</td><td>${v.irn ? A.chip("Generated") : A.chip("Due")}</td></tr>`).join("") || A.emptyRow(5, "No invoices this month.")}</tbody></table></div>`;
}

/* ---- stock ---- */
function pStock() {
  const q = stockQ.toLowerCase(), B = A.balances(A.S), rows = A.S.parts.map(p => ({ p, s: (B[p.id] || {}).MAIN || 0, pr: (B[p.id] || {}).PROD || 0 })).filter(({ p, s }) =>
    (!q || [p.code, p.desc, p.cat, p.pkg].join(" ").toLowerCase().includes(q)) &&
    (stockF === "all" || (stockF === "fg" && p.kind === "Finished") || (stockF === "comp" && !p.kind || stockF === "comp" && p.kind === "Component") || (stockF === "pb" && p.kind === "Patch board") || (stockF === "low" && s <= (+p.reorder || 0)) || (stockF === "zero" && s <= 0)))
    .sort((a, b) => b.s * (+b.p.buy || 0) - a.s * (+a.p.buy || 0));
  const f = (k, l) => `<button class="btn sm ${stockF === k ? "pri" : ""}" data-fn="dsf" data-arg="${k}">${l}</button>`;
  return `<div class="tools" style="margin-bottom:10px"><input id="dq" type="search" placeholder="Search part, category…" value="${A.esc(stockQ)}" aria-label="Search stock">${f("all", "All")}${f("comp", "Components")}${f("fg", "Our products")}${f("pb", "Patch boards")}${f("low", "At reorder")}${f("zero", "Out of stock")}</div>
    <div class="grid2"><div class="scroll" style="max-height:520px"><table class="stack"><thead><tr><th>Part</th><th class="num">Main store</th><th class="num">Free</th><th class="num">Prod. store</th></tr></thead><tbody>${rows.slice(0, 200).map(({ p, s, pr }) => { const fr = s - A.reserved(p.id); return `<tr class="${p.id === selPart ? "sel" : ""}"><td><button class="lnk2" data-fn="dpart" data-arg="${A.esc(p.id)}">${A.esc(p.code)}</button><span class="sub">${A.esc(p.kind === "Finished" ? (p.cat || "Our product") : (p.desc || p.cat || ""))}</span></td><td class="num">${s <= 0 ? `<span class="chip bad">${A.qty(s)}</span>` : A.qty(s)}</td><td class="num">${A.qty(fr)}</td><td class="num">${pr ? A.qty(pr) : "–"}</td></tr>`; }).join("") || A.emptyRow(4, "No parts match.")}</tbody></table></div>
    <div>${selPart ? partMoves(selPart) : '<p class="note">Click a part to see every movement — received, invoiced, made and used in production.</p>'}</div></div>`;
}
function partMoves(pid) {
  const p = A.P(pid), mv = A.moves(A.S).filter(m => m.p === pid), bal = { MAIN: 0, PROD: 0, SMT: 0, REJ: 0, RET: 0 }, B = A.balances(A.S)[pid] || { MAIN: 0, PROD: 0, SMT: 0, REJ: 0, RET: 0 };
  const boms = A.S.boms.filter(b => (b.lines || []).some(l => l.p === pid)).map(b => A.P(b.fg).code), short = { MAIN: "Main", PROD: "Prod.", SMT: "SMT", REJ: "Rejected", RET: "Returns" };
  return `<h3 style="margin-top:0">${A.esc(p.code)}</h3><p class="note">${[p.desc, p.pkg, "HSN " + (p.hsn || "—"), "rate ₹" + A.inr(p.buy), boms.length ? "used in " + boms.join(", ") : ""].filter(Boolean).map(A.esc).join(" · ")}</p>
    <div class="kpis"><div class="kpi"><span>Main store</span><b>${A.qty(B.MAIN)}</b></div><div class="kpi"><span>Production store</span><b>${A.qty(B.PROD)}</b></div><div class="kpi"><span>At SMT</span><b>${A.qty(B.SMT)}</b></div>${B.REJ ? `<div class="kpi"><span>Rejected</span><b>${A.qty(B.REJ)}</b></div>` : ""}${B.RET ? `<div class="kpi"><span>Market returns</span><b>${A.qty(B.RET)}</b></div>` : ""}</div>
    <div class="scroll" style="max-height:400px"><table class="mv"><thead><tr><th>Date</th><th>Doc</th><th>Movement</th><th>Store</th><th class="num">Qty</th></tr></thead><tbody>${mv.map(m => `<tr><td>${m.date ? A.dmy(m.date) : ""}</td><td>${A.esc(m.no)}</td><td>${A.esc(m.what)}</td><td>${short[m.loc]}</td><td class="num" style="color:${m.q < 0 ? "var(--bad)" : "var(--ok)"}">${m.q > 0 ? "+" : ""}${A.qty(m.q)}</td></tr>`).join("") || A.emptyRow(5, "No movements.")}</tbody></table></div>
    <div class="tools" style="margin-top:8px">${A.canW("parts") ? `<button class="btn sm" data-edit="parts" data-id="${A.esc(pid)}">Edit part</button>` : ""}${A.canW("xfer") && p.kind !== "Finished" ? `<button class="btn sm" data-fn="issue" data-arg="${A.esc(pid)}">Issue to production</button>` : ""}${A.canW("prod") && p.kind === "Finished" && A.S.boms.some(b => b.fg === pid) ? `<button class="btn sm pri" data-fn="makeFrom" data-arg="${A.esc(A.S.boms.find(b => b.fg === pid).id)}">Make more</button>` : ""}</div>`;
}

/* ---- purchase orders ---- */
function pPO() {
  const t = A.today(), rows = A.S.po.filter(p => ["Open", "Partial"].includes(A.poStatus(p))).sort((a, b) => (a.due || a.date).localeCompare(b.due || b.date));
  const byV = {}; rows.forEach(p => { const pend = p.lines.reduce((a, l) => a + Math.max(0, l.q - A.recvd(p, l.p)) * l.r, 0); byV[p.party] = (byV[p.party] || 0) + pend; });
  return `<div class="grid2"><div class="scroll"><table class="stack"><thead><tr><th>PO</th><th>Vendor</th><th>Pending items</th><th class="num">Pending ₹</th><th>Status</th></tr></thead><tbody>${rows.map(p => { const pend = p.lines.map(l => [l, Math.max(0, l.q - A.recvd(p, l.p))]).filter(x => x[1] > 0);
      return `<tr><td><button class="lnk2" data-fn="openPo" data-arg="${A.esc(p.id)}">${A.esc(p.no)}</button><span class="sub">${A.dmy(p.date)}${p.due ? " · due " + A.dmy(p.due) : ""}</span></td><td>${A.esc(A.PT(p.party).name)}</td><td>${pend.map(([l, q]) => `${A.esc(A.P(l.p).code)} × ${A.qty(q)}`).join("<br>")}</td><td class="num">${A.inr(pend.reduce((a, [l, q]) => a + q * l.r, 0))}</td><td>${p.due && p.due < t ? A.chip("Late") : A.chip(A.poStatus(p))}</td></tr>`; }).join("") || A.emptyRow(5, "No open purchase orders.")}</tbody></table></div>
    <div><h3 style="margin-top:0">Pending by vendor</h3>${Object.entries(byV).sort((a, b) => b[1] - a[1]).map(([v, x]) => `<div class="hb"><span>${A.esc(A.PT(v).name)}</span><i style="width:${x / Math.max(...Object.values(byV)) * 100}%"></i><b>₹${A.inr(x)}</b></div>`).join("") || '<p class="note">Nothing pending.</p>'}
    ${A.canW("po") ? `<p><button class="btn sm pri" data-new="po">New purchase order</button></p>` : ""}</div></div>`;
}

/* ---- purchase bills ---- */
function pBills() {
  const t = A.today(), os = outstanding(A.S, A.CTX).bills.filter(x => A.live(x.doc)).sort((a, b) => (b.doc.date).localeCompare(a.doc.date)), due = os.filter(x => x.due > 0.5);
  const bk = [0, 0, 0, 0]; due.forEach(x => { const d = ageDays(x.doc.due || x.doc.date, t); bk[d <= 0 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : 3] += x.due; });
  const L = ["Not yet due", "1–30 days late", "31–60 late", "Over 60 late"], mx = Math.max(1, ...bk);
  return `<div class="grid2"><div><h3 style="margin-top:0">Unpaid ₹${A.inr(bk.reduce((a, b) => a + b, 0))}</h3>${bk.map((v, i) => `<div class="hb"><span>${L[i]}</span><i style="width:${v / mx * 100}%;${i === 3 ? "background:var(--bad)" : ""}"></i><b>₹${A.inr(v)}</b></div>`).join("")}</div>
    <div class="scroll" style="max-height:480px"><table class="stack"><thead><tr><th>Bill</th><th>Vendor</th><th class="num">Total ₹</th><th class="num">Due ₹</th></tr></thead><tbody>${os.slice(0, 60).map(x => `<tr><td>${A.canR("bills") && A.fns.bill ? `<button class="lnk2" data-fn="bill" data-arg="${A.esc(x.doc.id)}">${A.esc(x.doc.billNo || x.doc.no)}</button>` : A.esc(x.doc.billNo || x.doc.no)}<span class="sub">${A.dmy(x.doc.date)}${x.doc.kind === "import" ? " · import" : ""}</span></td><td>${A.esc(A.PT(x.doc.party).name)}</td><td class="num">${A.inr(x.total)}</td><td class="num">${x.due > 0.5 ? `<b>${A.inr(x.due)}</b>` : A.chip("Paid")}</td></tr>`).join("") || A.emptyRow(4, "No purchase bills yet.")}</tbody></table></div></div>`;
}

/* ---- ledger ---- */
function pLedger() {
  const L = allAccounts(A.S), party = ["debtors", "creditors"].includes(led.acct), ps = A.S.parties.filter(p => led.acct === "debtors" ? p.type !== "Vendor" : p.type !== "Customer");
  const m = led.month, from = m ? m + "-01" : null, to = m ? m + "-31" : null, l = ledger(A.S, A.CTX, led.acct, party ? led.party : "", from, to), rows = l.rows.slice(-60);
  const amt = v => `${A.inr(Math.abs(v))} ${v < -0.004 ? "Cr" : v > 0.004 ? "Dr" : ""}`;
  return `<div class="tools" style="margin-bottom:10px"><select id="dla" aria-label="Ledger">${L.map(a => `<option value="${A.esc(a.id)}" ${a.id === led.acct ? "selected" : ""}>${A.esc(a.name)}</option>`).join("")}</select>${party ? `<select id="dlp" aria-label="Party"><option value="">All parties</option>${ps.map(p => `<option value="${A.esc(p.id)}" ${p.id === led.party ? "selected" : ""}>${A.esc(p.name)}</option>`).join("")}</select>` : ""}<input id="dlm" type="month" value="${A.esc(m)}" aria-label="Month (blank = all)"><button class="btn sm" data-fn="led" data-l="${A.esc(led.acct)}|${A.esc(led.party)}">Open full ledger</button></div>
    <div class="kpis"><div class="kpi"><span>Opening</span><b>${amt(l.open)}</b></div><div class="kpi"><span>Debits</span><b>${A.inr(l.rows.reduce((a, r) => a + Math.max(0, r.amt), 0))}</b></div><div class="kpi"><span>Credits</span><b>${A.inr(l.rows.reduce((a, r) => a + Math.max(0, -r.amt), 0))}</b></div><div class="kpi"><span>Closing</span><b>${amt(l.close)}</b></div></div>
    <div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Voucher</th><th>Particulars</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead><tbody>${rows.map(r => `<tr><td>${A.dmy(r.date)}</td><td>${A.esc(r.vno)}<span class="sub">${A.esc(r.vt)}</span></td><td>${A.esc(r.party ? (A.PT(r.party).name || r.party.replace(/^u:/, "")) + " · " : "")}${A.esc(r.nar)}</td><td class="num">${r.amt > 0 ? A.inr(r.amt) : ""}</td><td class="num">${r.amt < 0 ? A.inr(-r.amt) : ""}</td><td class="num">${amt(r.bal)}</td></tr>`).join("") || A.emptyRow(6, "No entries.")}</tbody></table></div>${l.rows.length > 60 ? `<p class="note">Showing the latest 60 of ${l.rows.length}. Open the full ledger for all.</p>` : ""}`;
}

/* ---- statement ---- */
function pStmt() {
  const ps = A.S.parties.filter(p => (A.canR("receipts") && p.type !== "Vendor") || (A.canR("bills") && p.type !== "Customer")).sort((a, b) => a.name.localeCompare(b.name));
  const pb = partyBalances(A.S, A.CTX), bal = p => (pb.debtors[p.id] || 0) + (pb.creditors[p.id] || 0);
  if (!stmtParty && ps.length) stmtParty = ps.slice().sort((a, b) => Math.abs(bal(b)) - Math.abs(bal(a)))[0].id;
  const p = A.PT(stmtParty), acct = p.type === "Vendor" ? "creditors" : "debtors", l = stmtParty ? ledger(A.S, A.CTX, acct, stmtParty, null, null) : null;
  const amt = v => `${A.inr(Math.abs(v))} ${v < -0.004 ? "Cr" : v > 0.004 ? "Dr" : ""}`, os = outstanding(A.S, A.CTX)[acct === "debtors" ? "inv" : "bills"].filter(x => x.doc.party === stmtParty && x.due > 0.5);
  return `<div class="tools" style="margin-bottom:10px"><select id="dsp" aria-label="Customer or vendor">${ps.map(x => `<option value="${A.esc(x.id)}" ${x.id === stmtParty ? "selected" : ""}>${A.esc(x.name)} · ${A.esc(x.type)} · ${amt(bal(x))}</option>`).join("")}</select>${stmtParty ? `<button class="btn sm pri" data-fn="stmt" data-arg="${A.esc(stmtParty)}">Print / PDF statement</button>` : ""}</div>
    ${l ? `<div class="kpis"><div class="kpi"><span>Balance</span><b>${amt(l.close)}</b><small>${acct === "debtors" ? "Dr = they owe us" : "Cr = we owe them"}</small></div><div class="kpi"><span>Open ${acct === "debtors" ? "invoices" : "bills"}</span><b>${os.length}</b><small>oldest ${os.length ? ageDays(os.reduce((a, x) => x.doc.date < a ? x.doc.date : a, os[0].doc.date), A.today()) + " days" : "—"}</small></div><div class="kpi"><span>GSTIN</span><b style="font-size:16px">${A.esc(p.gstin || "—")}</b><small>${A.esc(p.city || "")}</small></div></div>
    <div class="scroll"><table class="stack"><thead><tr><th>Date</th><th>Voucher</th><th>Particulars</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead><tbody><tr><td></td><td></td><td>Opening balance</td><td></td><td></td><td class="num">${amt(l.open)}</td></tr>${l.rows.map(r => `<tr><td>${A.dmy(r.date)}</td><td>${A.esc(r.vno)}</td><td>${A.esc(r.vt)} ${A.esc(r.nar)}</td><td class="num">${r.amt > 0 ? A.inr(r.amt) : ""}</td><td class="num">${r.amt < 0 ? A.inr(-r.amt) : ""}</td><td class="num">${amt(r.bal)}</td></tr>`).join("")}</tbody></table></div>` : '<p class="note">Add customers or vendors to see statements.</p>'}`;
}
