// Books module: purchase bills, money in/out, journals, outstanding, reports, chart of accounts, GST returns.
import { allAccounts, GROUPS, groupOf, billCalc, payCalc, postings, openings, trialBalance, profitLoss, balanceSheet, ledger, outstanding, partyBalances, ageDays, bucket, gstSummary, stockValueAt } from "./books-core.js";

let A, rng = { from: "", to: "" }, rep = "pl", ledSel = { acct: "bank-main", party: "" }, osTab = "rec", gstMonth = "";

export function init(app) {
  A = app;
  const V = [
    { k: "fin", t: "Finance overview", g: "Books", need: "receipts", roles: ["admin", "accounts"] },
    { k: "bills", t: "Purchase bills", g: "Books", need: "bills" },
    { k: "money-in", t: "Money in", g: "Books", need: "receipts" },
    { k: "money-out", t: "Money out", g: "Books", need: "payments" },
    { k: "journals", t: "Journals", g: "Books", need: "journals" },
    { k: "outstanding", t: "Receivables & payables", g: "Books", need: "bills", roles: ["admin", "accounts"] },
    { k: "reports", t: "Reports", g: "Books", need: "journals", roles: ["admin", "accounts"] },
    { k: "gstr", t: "GST returns", g: "Books", need: "bills", roles: ["admin", "accounts"] },
    { k: "coa", t: "Ledgers & opening", g: "Books", need: "accounts", roles: ["admin", "accounts"] }
  ];
  A.VIEWS.push(...V);
  Object.assign(A.R, { fin: viewFin, bills: viewBills, "money-in": viewIn, "money-out": viewOut, journals: viewJournals, outstanding: viewOutstanding, reports: viewReports, gstr: viewGstr, coa: viewCoa });
  Object.assign(A.fns, {
    bill: id => billForm(find("bills", id)), rcpt: id => receiptForm(find("receipts", id)), pay: id => paymentForm(find("payments", id)), jv: id => journalForm(find("journals", id)),
    acct: id => acctForm(allAccounts(A.S).find(a => a.id === id)), rep: k => { rep = k; A.render(); }, ostab: k => { osTab = k; A.render(); },
    led: (_, el) => { const [acct, party] = el.dataset.l.split("|"); ledSel = { acct, party: party || "" }; rep = "ledger"; location.hash = "reports"; A.render(); },
    rngapply: () => { rng.from = A.$("#rf").value; rng.to = A.$("#rt").value; A.render(); },
    repcsv: () => A.save(`STMD_${rep}_${A.today()}.csv`, tableCsv(A.$("#rep table"))), repprint: () => printReport(),
    opening: () => openingForm(), gstcsv: k => gstCsv(k), stmt: pid => statement(pid)
  });
  const old = A.badges; A.badges = () => ({ ...(old ? old() : {}), bills: A.canR("bills") ? outstanding(A.S, A.CTX).bills.filter(b => b.due > 0.5 && b.doc.due && b.doc.due < A.today()).length : 0 });
}
const find = (c, id) => id ? A.S[c].find(x => x.id === id) : null;
/* Cheque details shown on money in / money out when Mode = Cheque. A bounced or stopped cheque cancels the voucher,
   so the invoice or bill becomes due again. */
export const CHQ_IN = ["In hand", "Deposited", "Cleared", "Bounced"], CHQ_OUT = ["Issued", "Cleared", "Bounced", "Stopped"];
export const CHQ_BAD = ["Bounced", "Stopped"];
function chqUI(f, d, recv) {
  const box = A.$("#chq");
  const draw = () => { const on = f.mode.value === "Cheque"; f.ref.required = on; f.ref.placeholder = on ? "Cheque no." : "";
    box.innerHTML = on ? `${A.F("chqDate", "Cheque date *", d.chqDate || f.date.value, "date", "required")}${recv ? A.F("chqBank", "Drawn on bank", d.chqBank) : ""}
      ${A.SEL("chqStatus", "Cheque status", d.chqStatus || (recv ? "In hand" : "Issued"), (recv ? CHQ_IN : CHQ_OUT).map(x => [x, x]))}
      ${recv ? A.F("chqDep", "Deposited on", d.chqDep, "date") : ""}${A.F("chqClr", "Cleared on", d.chqClr, "date")}${A.F("chqBounce", "Bounced / stopped on", d.chqBounce, "date")}` : ""; };
  f.mode.addEventListener("change", draw); draw();
}
function chqSave(v, old) {
  if (v.mode !== "Cheque") { ["chqDate", "chqBank", "chqStatus", "chqDep", "chqClr", "chqBounce"].forEach(k => delete v[k]); return; }
  if (CHQ_BAD.includes(v.chqStatus)) { v.status = "Cancelled"; if (!v.chqBounce) v.chqBounce = A.today(); }
  else if (v.status === "Cancelled" && CHQ_BAD.includes(old.chqStatus)) v.status = "Active";
  if (v.chqStatus === "Cleared" && !v.chqClr) v.chqClr = A.today();
  if (v.chqStatus === "Deposited" && !v.chqDep) v.chqDep = A.today();
}
const accts = () => allAccounts(A.S);
const aName = id => (accts().find(a => a.id === id) || {}).name || id;
const banks = () => accts().filter(a => ["Bank Accounts", "Cash-in-Hand"].includes(a.group));
const fyStart = d => { const [y, m] = d.split("-").map(Number); return (m >= 4 ? y : y - 1) + "-04-01"; };
function range() {
  const bf = A.S.settings.booksFrom || "2026-12-01";
  if (!rng.to) rng.to = A.today(); if (!rng.from) rng.from = fyStart(rng.to) < bf ? bf : fyStart(rng.to);
  return rng;
}
const P = () => postings(A.S, A.CTX);
const amt = v => `<span class="num">${A.inr(Math.abs(v))}${v < -0.004 ? " Cr" : v > 0.004 ? " Dr" : ""}</span>`;
const vendors = () => A.S.parties.filter(p => p.type === "Vendor" || p.type === "Both");
const customers = () => A.S.parties.filter(p => p.type !== "Vendor");
const opts = (list, v, blank) => (blank ? `<option value="">${blank}</option>` : "") + list.map(x => `<option value="${A.esc(x.id)}" ${x.id === v ? "selected" : ""}>${A.esc(x.name)}</option>`).join("");
const rangeBar = () => { const r = range(); return `<div class="tools"><label class="rl">From <input type="date" id="rf" value="${r.from}"></label><label class="rl">To <input type="date" id="rt" value="${r.to}"></label><button class="btn sm" data-fn="rngapply">Apply</button></div>`; };

/* ---------------- overview ---------------- */
function viewFin() {
  const os = outstanding(A.S, A.CTX), t = A.today(), recv = os.inv.filter(x => x.due > 0.5), pay = os.bills.filter(x => x.due > 0.5);
  const tb = trialBalance(A.S, A.CTX, null, t), bal = id => (tb.find(r => r.acct === id) || {}).close || 0;
  const cashBank = banks().map(b => ({ b, v: bal(b.id) })), mon = t.slice(0, 7) + "-01";
  const g = gstSummary(A.S, A.CTX, mon, t), pl = canPL() ? profitLoss(A.S, A.CTX, range().from, t) : null;
  const sum = (a, k = "due") => a.reduce((s, x) => s + x[k], 0), over = recv.filter(x => ageDays(x.doc.date, t) > 30), pb = partyBalances(A.S, A.CTX);
  const toRecv = Object.values(pb.debtors).reduce((a, v) => a + Math.max(0, v), 0), toPay = Object.values(pb.creditors).reduce((a, v) => a + Math.max(0, -v), 0);
  return A.head("Finance overview", `As on ${A.dmy(t)} · books from ${A.dmy(A.S.settings.booksFrom || "2026-12-01")}`, `<button class="btn" data-new="receipts" data-fn="rcpt">Record money in</button><button class="btn pri" data-new="payments" data-fn="pay">Record money out</button>`) +
    `<div class="kpis"><div class="kpi"><span>To receive from customers</span><b>₹${A.inr(toRecv)}</b><small>${recv.length} open invoices · ${over.length} over 30 days</small></div>
    <div class="kpi"><span>To pay vendors</span><b>₹${A.inr(toPay)}</b><small>${pay.length} unpaid bills</small></div>
    <div class="kpi"><span>Cash & bank</span><b>₹${A.inr(cashBank.reduce((a, x) => a + x.v, 0))}</b><small>${cashBank.map(x => A.esc(x.b.name) + " " + A.inr(x.v)).join(" · ")}</small></div>
    <div class="kpi"><span>GST payable this month (est.)</span><b>₹${A.inr(Math.max(0, g.net.c) + Math.max(0, g.net.s) + Math.max(0, g.net.i))}</b><small>Output ${A.inr(g.out.c + g.out.s + g.out.i)} − ITC ${A.inr(g.itc.c + g.itc.s + g.itc.iTotal)}</small></div>
    ${pl ? `<div class="kpi"><span>Net profit this year</span><b style="color:${pl.net < 0 ? "var(--bad)" : "var(--ok)"}">₹${A.inr(pl.net)}</b><small>Gross profit ₹${A.inr(pl.gross)}</small></div>` : ""}</div>
    <div class="grid2"><div class="sheet"><h2>Overdue from customers</h2><table class="stack"><thead><tr><th>Invoice</th><th>Customer</th><th class="num">Days</th><th class="num">Due ₹</th></tr></thead><tbody>${over.sort((a, b) => a.doc.date.localeCompare(b.doc.date)).slice(0, 10).map(x => `<tr><td><b>${A.esc(x.doc.no)}</b><span class="sub">${A.dmy(x.doc.date)}</span></td><td>${A.esc(A.PT(x.doc.party).name)}</td><td class="num">${ageDays(x.doc.date, t)}</td><td class="num">${A.inr(x.due)}</td></tr>`).join("") || A.emptyRow(4, "Nothing overdue.")}</tbody></table></div>
    <div class="sheet"><h2>Bills to pay</h2><table class="stack"><thead><tr><th>Bill</th><th>Vendor</th><th class="num">Due ₹</th></tr></thead><tbody>${pay.sort((a, b) => (a.doc.due || a.doc.date).localeCompare(b.doc.due || b.doc.date)).slice(0, 10).map(x => `<tr><td><b>${A.esc(x.doc.billNo || x.doc.no)}</b><span class="sub">${x.doc.due ? "due " + A.dmy(x.doc.due) : A.dmy(x.doc.date)}</span></td><td>${A.esc(A.PT(x.doc.party).name)}</td><td class="num">${A.inr(x.due)}</td></tr>`).join("") || A.emptyRow(3, "No unpaid bills.")}</tbody></table></div></div>`;
}
const canPL = () => ["admin", "accounts"].includes(A.me().role);

/* ---------------- purchase bills ---------------- */
function viewBills() {
  const os = outstanding(A.S, A.CTX), rows = os.bills.filter(x => A.inFY(x.doc)).filter(x => A.match(x.doc.no, x.doc.billNo, A.PT(x.doc.party).name)).sort((a, b) => (b.doc.date + b.doc.no).localeCompare(a.doc.date + a.doc.no));
  const unbilled = A.S.grn.filter(g => !A.S.bills.some(b => b.grn === g.id && A.live(b)));
  return A.head("Purchase bills", "Vendor invoices. Domestic bills claim GST input; import bills record customs duty and IGST paid at customs.", A.search("Search bill, vendor…") + `<button class="btn pri" data-new="bills" data-fn="bill">New bill</button>`) +
    (unbilled.length ? `<p class="note">${unbilled.length} goods receipt(s) not billed yet: ${unbilled.slice(0, 6).map(g => A.esc(g.no)).join(", ")}${unbilled.length > 6 ? "…" : ""}</p>` : "") +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Bill</th><th>Date</th><th>Vendor</th><th>Type</th><th class="num">Total ₹</th><th class="num">Paid ₹</th><th class="num">Due ₹</th><th></th></tr></thead><tbody>${rows.map(x => `<tr><td><b>${A.esc(x.doc.billNo || "")}</b><span class="sub">${A.esc(x.doc.no)}</span></td><td>${A.dmy(x.doc.date)}${x.doc.due ? `<span class="sub">due ${A.dmy(x.doc.due)}</span>` : ""}</td><td>${A.esc(A.PT(x.doc.party).name)}</td><td>${x.doc.kind === "import" ? A.chip("Import") : "Domestic"}${x.doc.status === "Cancelled" ? " " + A.chip("Cancelled") : ""}</td><td class="num">${A.inr(x.total)}</td><td class="num">${A.inr(x.paid)}</td><td class="num">${x.due > 0.5 ? `<b>${A.inr(x.due)}</b>` : A.chip("Paid")}</td><td class="num"><button class="btn sm" data-fn="bill" data-arg="${A.esc(x.doc.id)}">Open</button></td></tr>`).join("") || A.emptyRow(8, "No purchase bills yet.")}</tbody></table></div>`;
}
function billForm(b) {
  const isNew = !b; b = b ? JSON.parse(JSON.stringify(b)) : { date: A.today(), kind: "domestic", lines: [{ p: "", q: "", r: "" }], fx: 96, cur: "USD" };
  if (isNew) b.no = A.nextNo("bills", b.date);
  const ro = !A.canW("bills"), grns = A.S.grn.filter(g => g.id === b.grn || !A.S.bills.some(x => x.grn === g.id && A.live(x)));
  A.open(isNew ? "New purchase bill" : "Purchase bill " + (b.billNo || b.no), `<form id="f" class="form">
    ${A.F("no", "Our ref *", b.no, "text", "required")}${A.SEL("party", "Vendor *", b.party || "", [["", "Choose vendor…"], ...vendors().map(v => [v.id, v.name])])}
    ${A.F("billNo", "Vendor invoice no. *", b.billNo, "text", "required")}${A.F("date", "Invoice date *", b.date, "date", "required")}${A.F("due", "Due date", b.due, "date")}
    ${A.SEL("kind", "Type", b.kind, [["domestic", "Domestic (GST)"], ["import", "Import (Bill of Entry)"]])}
    ${A.SEL("grn", "Against goods receipt", b.grn || "", [["", "— none —"], ...grns.map(g => [g.id, g.no + " · " + (A.PT(g.party).name || "")])])}
    ${b.status ? A.SEL("status", "Status", b.status, [["Active", "Active"], ["Cancelled", "Cancelled"]]) : ""}</form>
    <p class="note" id="gnote"></p><div id="impF"></div><div class="sec">Items</div><div class="scroll"><table class="lines"><thead><tr><th>Part</th><th class="num">Qty</th><th class="num" id="rh">Rate ₹</th><th class="num gstc">GST %</th><th class="num">Amount</th><th></th></tr></thead><tbody id="ln"></tbody></table></div>
    <button class="btn sm" id="addl" type="button">Add item</button><div class="tot" id="tot"></div>
    <label class="form" style="margin-top:12px"><span style="font-size:13px;color:var(--mute)">Notes</span><textarea form="f" name="notes">${A.esc(b.notes)}</textarea></label><div class="err" id="er"></div>`,
    `${!isNew && !ro ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button>${ro ? "" : `<button class="btn pri" id="sv">Save bill</button>`}`);
  const f = A.$("#f"), ln = A.$("#ln");
  const impFields = () => { const imp = f.kind.value === "import"; A.$("#rh").textContent = imp ? "Rate (" + (b.cur || "USD") + ")" : "Rate ₹"; document.querySelectorAll(".gstc").forEach(x => x.style.display = imp ? "none" : "");
    A.$("#impF").innerHTML = imp ? `<div class="sec">Customs (Bill of Entry)</div><div class="form" id="imp">${A.F("cur", "Currency", b.cur || "USD")}${A.F("fx", "Exchange rate ₹", b.fx || 96, "number", 'step="0.0001"')}${A.F("boe", "Bill of Entry no.", b.boe)}${A.F("boeDt", "BoE date", b.boeDt, "date")}${A.F("bcd", "Basic customs duty ₹", b.bcd, "number", 'step="0.01"')}${A.F("sws", "Social welfare surcharge ₹", b.sws, "number", 'step="0.01"')}${A.F("cigst", "IGST paid at customs ₹", b.cigst, "number", 'step="0.01"')}${A.SEL("dutyFrom", "Duty paid from", b.dutyFrom || "bank-main", banks().map(x => [x.id, x.name]))}</div>`
      : `<div class="form" style="margin-top:12px">${A.F("freight", "Freight / other charges ₹", b.freight, "number", 'step="0.01"')}${A.SEL("freightGst", "GST on freight %", String(b.freightGst ?? 18), [["0", "0"], ["5", "5"], ["12", "12"], ["18", "18"]])}${A.F("svc", "SMT / job work charges ₹", b.svc, "number", 'step="0.01"')}${A.SEL("svcGst", "GST on job work %", String(b.svcGst ?? 18), [["0", "0"], ["5", "5"], ["12", "12"], ["18", "18"]])}</div>`;
    A.$("#impF").querySelectorAll("input,select").forEach(x => { x.setAttribute("form", "f"); x.oninput = tot; }); draw(); };
  const read = () => { const v = Object.fromEntries(new FormData(f)); return { ...b, ...v }; };
  const draw = () => { const imp = f.kind.value === "import"; ln.innerHTML = b.lines.map((l, i) => `<tr><td style="min-width:200px"><select data-i="${i}" data-k="p" aria-label="Part"><option value="">Choose part…</option>${A.S.parts.map(p => `<option value="${A.esc(p.id)}" ${p.id === l.p ? "selected" : ""}>${A.esc(p.code)}</option>`).join("")}</select></td><td><input class="q num" type="number" min="0" data-i="${i}" data-k="q" value="${A.esc(l.q)}" aria-label="Quantity"></td><td><input class="r num" type="number" min="0" step="0.0001" data-i="${i}" data-k="r" value="${A.esc(l.r)}" aria-label="Rate"></td><td class="gstc" ${imp ? 'style="display:none"' : ""}><select data-i="${i}" data-k="gst" aria-label="GST rate">${[0, 5, 12, 18, 28].map(g => `<option ${+(l.gst ?? A.P(l.p).gst ?? 18) === g ? "selected" : ""}>${g}</option>`).join("")}</select></td><td class="num" id="a${i}"></td><td><button type="button" class="btn sm ghost" data-rl="${i}" aria-label="Remove">✕</button></td></tr>`).join(""); tot(); };
  const tot = () => { const c = billCalc(read(), A.CTX); c.lines.forEach((l, i) => { const e = A.$("#a" + i); if (e) e.textContent = A.inr(l.tx); });
    A.$("#tot").innerHTML = c.imp ? `<span>Assessable value (₹)</span><b>₹${A.inr(c.ass)}</b><span>Customs duty</span><b>₹${A.inr(c.duty)}</b><span>IGST at customs (input credit)</span><b>₹${A.inr(c.cigst)}</b><span class="g">Payable to vendor</span><b class="g">₹${A.inr(c.total)}</b>`
      : `<span>Taxable</span><b>₹${A.inr(c.ass + c.other + c.svc)}</b>${c.intra ? `<span>CGST</span><b>₹${A.inr(c.cg)}</b><span>SGST</span><b>₹${A.inr(c.sg)}</b>` : `<span>IGST</span><b>₹${A.inr(c.ig)}</b>`}<span>Round off</span><b>${A.inr(c.round)}</b><span class="g">Bill total</span><b class="g">₹${A.inr(c.total)}</b>`; };
  ln.addEventListener("input", e => { const t = e.target, i = +t.dataset.i, k = t.dataset.k; if (k === undefined) return; b.lines[i][k] = t.value; if (k === "p") { const p = A.P(t.value); if (!b.lines[i].r) b.lines[i].r = f.kind.value === "import" ? (p.usd || "") : p.buy; b.lines[i].gst = p.gst ?? 18; draw(); } else tot(); });
  ln.addEventListener("click", e => { const x = e.target.closest("[data-rl]"); if (x) { b.lines.splice(+x.dataset.rl, 1); if (!b.lines.length) b.lines.push({ p: "", q: "", r: "" }); draw(); } });
  A.$("#addl").onclick = () => { b.lines.push({ p: "", q: "", r: "" }); draw(); };
  f.kind.onchange = () => { b.kind = f.kind.value; impFields(); }; f.party.onchange = tot;
  f.grn.onchange = () => { const g = A.S.grn.find(x => x.id === f.grn.value); if (!g) return; f.party.value = g.party; b.lines = g.lines.map(l => ({ p: l.p, q: l.q, r: f.kind.value === "import" ? (A.P(l.p).usd || "") : l.r, gst: A.P(l.p).gst ?? 18 })); if (!f.billNo.value && g.ref) f.billNo.value = g.ref; draw(); };
  const gn = () => A.$("#gnote").textContent = f.grn.value ? "" : "Stock is added when goods are received in Incoming. Link this bill to that goods receipt so stock and books agree."; f.grn.addEventListener("change", gn); gn();
  impFields();
  if (ro) { A.$("#dB").querySelectorAll("input,select,textarea,button").forEach(x => x.disabled = true); return; }
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; const v = read(); v.lines = b.lines.filter(l => l.p && +l.q > 0).map(l => ({ p: l.p, q: +l.q, r: +l.r || 0, gst: +(l.gst ?? 18) }));
    if (!v.lines.length && !(+v.svc)) { A.$("#er").textContent = "Add at least one item, or job work charges."; return; }
    ["fx", "bcd", "sws", "cigst", "freight", "freightGst", "svc", "svcGst"].forEach(k => { if (v[k] !== undefined) v[k] = +v[k] || 0; }); if (!v.status) v.status = "Active";
    await A.put("bills", v); A.close(); A.toast("Bill saved"); };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => A.ask("Delete bill " + (b.billNo || b.no) + "?", async () => { await A.del("bills", b.id); A.close(); });
}

/* ---------------- money in ---------------- */
function viewIn() {
  const rows = A.S.receipts.filter(A.inFY).filter(r => A.match(r.no, A.PT(r.party).name, r.ref)).sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  return A.head("Money in", "Payments received from customers, matched against their invoices.", A.search("Search customer, reference…") + `<button class="btn pri" data-new="receipts" data-fn="rcpt">Record money in</button>`) +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Receipt</th><th>Date</th><th>Customer</th><th>Into</th><th>Against</th><th class="num">Amount ₹</th><th></th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${A.esc(r.no)}</b><span class="sub">${A.esc(r.mode || "")} ${A.esc(r.ref || "")}</span></td><td>${A.dmy(r.date)}</td><td>${A.esc(A.PT(r.party).name)}</td><td>${A.esc(aName(r.acct))}</td><td>${(r.alloc || []).map(a => A.esc((A.S.inv.find(i => i.id === a.id) || {}).no || "?")).join(", ") || "On account"}</td><td class="num">${A.inr(r.amount)}${+r.tds ? `<span class="sub">+ TDS ${A.inr(r.tds)}</span>` : ""}</td><td class="num"><button class="btn sm" data-fn="rcpt" data-arg="${A.esc(r.id)}">Open</button></td></tr>`).join("") || A.emptyRow(7, "No receipts recorded yet.")}</tbody></table></div>`;
}
function allocUI(kind, party, cur) {
  const os = outstanding(A.S, A.CTX), list = (kind === "inv" ? os.inv : os.bills).filter(x => x.doc.party === party);
  const mine = Object.fromEntries((cur || []).map(a => [a.id, +a.amt]));
  const rows = list.map(x => ({ ...x, due: A.n2(x.due + (mine[x.doc.id] || 0)) })).filter(x => x.due > 0.005 || mine[x.doc.id]);
  return rows.length ? `<table class="lines"><thead><tr><th>${kind === "inv" ? "Invoice" : "Bill"}</th><th>Date</th><th class="num">Due ₹</th><th class="num">Apply ₹</th></tr></thead><tbody>${rows.map(x => `<tr><td>${A.esc(x.doc.billNo || x.doc.no)}</td><td>${A.dmy(x.doc.date)}</td><td class="num">${A.inr(x.due)}</td><td><input class="r num al" type="number" step="0.01" min="0" max="${x.due}" data-id="${A.esc(x.doc.id)}" data-due="${x.due}" value="${mine[x.doc.id] || ""}" aria-label="Amount applied"></td></tr>`).join("")}</tbody></table><button type="button" class="btn sm" id="auto">Apply oldest first</button>` : `<p class="note">No open ${kind === "inv" ? "invoices" : "bills"} for this party — the amount is kept on account.</p>`;
}
const readAlloc = () => [...document.querySelectorAll(".al")].map(i => ({ id: i.dataset.id, amt: +i.value || 0 })).filter(a => a.amt > 0);
function wireAlloc(total) { const b = A.$("#auto"); if (b) b.onclick = () => { let left = total(); document.querySelectorAll(".al").forEach(i => { const v = Math.min(left, +i.dataset.due); i.value = v > 0 ? A.n2(v) : ""; left = A.n2(left - Math.max(0, v)); }); }; }
export function receiptForm(r, preset) {
  const isNew = !r; r = r ? { ...r } : { date: A.today(), acct: "bank-main", mode: "NEFT", ...(preset || {}) }; if (isNew) r.no = A.nextNo("receipts", r.date);
  A.open(isNew ? "Record money in" : "Receipt " + r.no, `<form id="f" class="form">${A.F("no", "Receipt no. *", r.no, "text", "required")}${A.F("date", "Date *", r.date, "date", "required")}
    ${A.SEL("party", "Customer *", r.party || "", [["", "Choose customer…"], ...customers().map(c => [c.id, c.name])])}${A.SEL("acct", "Received into", r.acct, banks().map(b => [b.id, b.name]))}
    ${A.F("amount", "Amount received ₹ *", r.amount, "number", 'step="0.01" min="0.01" required')}${A.F("tds", "TDS deducted by customer ₹", r.tds, "number", 'step="0.01" min="0"')}
    ${A.SEL("mode", "Mode", r.mode, [["NEFT", "NEFT"], ["RTGS", "RTGS"], ["IMPS", "IMPS"], ["UPI", "UPI"], ["Cheque", "Cheque"], ["Cash", "Cash"]])}${A.F("ref", "UTR / cheque no.", r.ref)}<span id="chq" style="display:contents"></span>
    ${r.status ? A.SEL("status", "Status", r.status, [["Active", "Active"], ["Cancelled", "Cancelled (bounced / wrong)"]]) : ""}${A.F("notes", "Narration", r.notes, "textarea")}</form>
    <div class="sec">Match to invoices</div><div id="al"></div><div class="err" id="er"></div>`,
    `${!isNew ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button><button class="btn pri" id="sv">Save</button>`);
  const f = A.$("#f"), total = () => (+f.amount.value || 0) + (+f.tds.value || 0);
  const drawAl = () => { A.$("#al").innerHTML = f.party.value ? allocUI("inv", f.party.value, f.party.value === r.party ? r.alloc : []) : '<p class="note">Choose a customer to see open invoices.</p>'; wireAlloc(total); };
  f.party.onchange = drawAl; drawAl(); chqUI(f, r, true);
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; const v = { ...r, ...Object.fromEntries(new FormData(f)) }; v.amount = +v.amount; v.tds = +v.tds || 0; v.alloc = readAlloc();
    const s = v.alloc.reduce((a, x) => a + x.amt, 0); if (s > v.amount + v.tds + 0.01) { A.$("#er").textContent = `Matched ₹${A.inr(s)} is more than received ₹${A.inr(v.amount + v.tds)}.`; return; }
    if ([...document.querySelectorAll(".al")].some(i => +i.value > +i.dataset.due + 0.01)) { A.$("#er").textContent = "An amount is more than that invoice's due."; return; }
    if (!v.status) v.status = "Active"; chqSave(v, r); delete v.after; const saved = await A.put("receipts", v); A.close(); A.toast("Receipt saved"); if (preset?.after) preset.after(saved); };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => A.ask("Delete receipt " + r.no + "?", async () => { await A.del("receipts", r.id); A.close(); });
}

/* ---------------- money out ---------------- */
function viewOut() {
  const rows = A.S.payments.filter(A.inFY).filter(p => A.match(p.no, A.PT(p.party).name, aName(p.to), p.ref, p.payee)).sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  return A.head("Money out", "Vendor payments, expenses paid from bank or cash, salary and tax payments, and transfers.", A.search("Search payee, ledger…") + `<button class="btn pri" data-new="payments" data-fn="pay">Record money out</button>`) +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Voucher</th><th>Date</th><th>Paid to</th><th>For</th><th>From</th><th class="num">Amount ₹</th><th></th></tr></thead><tbody>${rows.map(p => `<tr><td><b>${A.esc(p.no)}</b><span class="sub">${A.esc(p.mode || "")} ${A.esc(p.ref || "")}</span></td><td>${A.dmy(p.date)}</td><td>${A.esc(p.kind === "vendor" ? A.PT(p.party).name : p.payee || aName(p.to))}</td><td>${p.kind === "vendor" ? (p.alloc || []).map(a => A.esc(((A.S.bills.find(b => b.id === a.id) || {}).billNo) || "?")).join(", ") || "On account" : A.esc(aName(p.to))}</td><td>${A.esc(aName(p.acct))}</td><td class="num">${A.inr(p.kind === "vendor" ? p.amount : payCalc(p).gross - (+p.tds || 0))}</td><td class="num"><button class="btn sm" data-fn="pay" data-arg="${A.esc(p.id)}">Open</button></td></tr>`).join("") || A.emptyRow(7, "No payments recorded yet.")}</tbody></table></div>`;
}
export function paymentForm(p, preset) {
  const isNew = !p; p = p ? { ...p } : { date: A.today(), acct: "bank-main", kind: "vendor", mode: "NEFT", intra: "yes", ...(preset || {}) }; if (isNew) p.no = A.nextNo("payments", p.date);
  const ledgers = accts().filter(a => !["debtors", "creditors"].includes(a.id));
  A.open(isNew ? "Record money out" : "Payment " + p.no, `<form id="f" class="form">${A.F("no", "Voucher no. *", p.no, "text", "required")}${A.F("date", "Date *", p.date, "date", "required")}
    ${A.SEL("kind", "Payment for", p.kind, [["vendor", "Vendor bill(s)"], ["account", "Expense, salary, tax or transfer"]])}${A.SEL("acct", "Paid from", p.acct, banks().map(b => [b.id, b.name]))}
    <span id="kv" style="display:contents"></span>
    ${A.SEL("mode", "Mode", p.mode, [["NEFT", "NEFT"], ["RTGS", "RTGS"], ["IMPS", "IMPS"], ["UPI", "UPI"], ["Cheque", "Cheque"], ["Cash", "Cash"], ["Card", "Card"], ["Auto debit", "Auto debit"]])}${A.F("ref", "UTR / cheque no.", p.ref)}<span id="chq" style="display:contents"></span>
    ${p.status ? A.SEL("status", "Status", p.status, [["Active", "Active"], ["Cancelled", "Cancelled"]]) : ""}${A.F("notes", "Narration", p.notes, "textarea")}</form><div id="al"></div><div class="tot" id="tot"></div><div class="err" id="er"></div>`,
    `${!isNew ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button><button class="btn pri" id="sv">Save</button>`);
  const f = A.$("#f");
  const kindUI = () => { const v = f.kind.value === "vendor";
    A.$("#kv").innerHTML = v ? `${A.SEL("party", "Vendor *", p.party || "", [["", "Choose vendor…"], ...vendors().map(x => [x.id, x.name])])}${A.F("amount", "Amount paid ₹ *", p.amount, "number", 'step="0.01" min="0.01" required')}${A.F("tds", "TDS deducted by us ₹", p.tds, "number", 'step="0.01" min="0"')}`
      : `${A.SEL("to", "Ledger (what it’s for) *", p.to || "", [["", "Choose ledger…"], ...ledgers.map(a => [a.id, a.name + " · " + a.group])])}${A.F("payee", "Paid to (name)", p.payee)}${A.F("taxable", "Amount before GST ₹ *", p.taxable, "number", 'step="0.01" min="0.01" required')}${A.SEL("gst", "GST on bill %", String(p.gst || 0), [["0", "No GST / not claiming"], ["5", "5"], ["12", "12"], ["18", "18"], ["28", "28"]])}${A.SEL("intra", "Supplier location", p.intra || "yes", [["yes", "Uttar Pradesh (CGST+SGST)"], ["no", "Other state (IGST)"]])}${A.F("gstin", "Supplier GSTIN (for input credit)", p.gstin, "text", 'maxlength="15"')}${A.F("tds", "TDS deducted by us ₹", p.tds, "number", 'step="0.01" min="0"')}`;
    drawAl(); f.querySelectorAll("input,select").forEach(x => x.addEventListener("input", tot)); tot(); };
  const drawAl = () => { if (f.kind.value !== "vendor") { A.$("#al").innerHTML = ""; return; } A.$("#al").innerHTML = '<div class="sec">Match to bills</div>' + (f.party.value ? allocUI("bill", f.party.value, f.party.value === p.party ? p.alloc : []) : '<p class="note">Choose a vendor to see unpaid bills.</p>'); wireAlloc(() => (+f.amount.value || 0) + (+f.tds.value || 0)); if (f.party) f.party.onchange = drawAl; };
  const tot = () => { if (f.kind.value === "vendor" || !f.taxable) { A.$("#tot").innerHTML = ""; return; } const c = payCalc({ taxable: f.taxable.value, gst: f.gst.value, intra: f.intra.value }), t = +f.tds.value || 0;
    A.$("#tot").innerHTML = `<span>Bill amount</span><b>₹${A.inr(c.gross)}</b>${c.c + c.s + c.i ? `<span>GST input credit</span><b>₹${A.inr(c.c + c.s + c.i)}</b>` : ""}${t ? `<span>Less TDS</span><b>₹${A.inr(t)}</b>` : ""}<span class="g">Paid from bank / cash</span><b class="g">₹${A.inr(c.gross - t)}</b>`; };
  f.kind.onchange = kindUI; kindUI(); chqUI(f, p, false);
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; const v = { ...p, ...Object.fromEntries(new FormData(f)) }; v.tds = +v.tds || 0;
    if (v.kind === "vendor") { v.amount = +v.amount; v.alloc = readAlloc(); const s = v.alloc.reduce((a, x) => a + x.amt, 0); if (s > v.amount + v.tds + 0.01) { A.$("#er").textContent = "Matched amount is more than paid."; return; } delete v.to; }
    else { v.taxable = +v.taxable; v.gst = +v.gst || 0; v.amount = A.n2(payCalc(v).gross - v.tds); if (!v.to) { A.$("#er").textContent = "Choose a ledger."; return; } delete v.alloc; }
    if (!v.status) v.status = "Active"; chqSave(v, p); delete v.after; const saved = await A.put("payments", v); A.close(); A.toast("Payment saved"); if (preset?.after) preset.after(saved); };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => A.ask("Delete payment " + p.no + "?", async () => { await A.del("payments", p.id); A.close(); });
}

/* ---------------- journals ---------------- */
function viewJournals() {
  const rows = A.S.journals.filter(A.inFY).filter(j => A.match(j.no, j.notes, (j.lines || []).map(l => aName(l.acct)).join(" "))).sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  return A.head("Journals", "Adjustments such as depreciation, provisions, corrections and contra entries.", A.search("Search…") + `<button class="btn pri" data-new="journals" data-fn="jv">New journal</button>`) +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Voucher</th><th>Date</th><th>Entries</th><th class="num">Amount ₹</th><th></th></tr></thead><tbody>${rows.map(j => `<tr><td><b>${A.esc(j.no)}</b><span class="sub">${A.esc(j.notes || "")}</span></td><td>${A.dmy(j.date)}</td><td>${(j.lines || []).map(l => `${+l.dr ? "Dr" : "Cr"} ${A.esc(aName(l.acct))}${l.party ? " · " + A.esc(A.PT(l.party).name) : ""}`).join("<br>")}</td><td class="num">${A.inr((j.lines || []).reduce((a, l) => a + (+l.dr || 0), 0))}</td><td class="num"><button class="btn sm" data-fn="jv" data-arg="${A.esc(j.id)}">Open</button></td></tr>`).join("") || A.emptyRow(5, "No journals yet.")}</tbody></table></div>`;
}
function journalForm(j) {
  const isNew = !j; j = j ? JSON.parse(JSON.stringify(j)) : { date: A.today(), lines: [{ acct: "", dr: "", cr: "" }, { acct: "", dr: "", cr: "" }] }; if (isNew) j.no = A.nextNo("journals", j.date);
  const L = accts();
  A.open(isNew ? "New journal" : "Journal " + j.no, `<form id="f" class="form">${A.F("no", "Voucher no. *", j.no, "text", "required")}${A.F("date", "Date *", j.date, "date", "required")}${A.F("notes", "Narration *", j.notes, "text", "required")}</form>
    <div class="scroll"><table class="lines"><thead><tr><th>Ledger</th><th>Party</th><th class="num">Debit ₹</th><th class="num">Credit ₹</th><th></th></tr></thead><tbody id="ln"></tbody></table></div><button class="btn sm" id="addl" type="button">Add line</button><div class="tot" id="tot"></div><div class="err" id="er"></div>`,
    `${!isNew ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button><button class="btn pri" id="sv">Save</button>`);
  const ln = A.$("#ln");
  const draw = () => { ln.innerHTML = j.lines.map((l, i) => `<tr><td style="min-width:200px"><select data-i="${i}" data-k="acct" aria-label="Ledger"><option value="">Choose…</option>${L.map(a => `<option value="${A.esc(a.id)}" ${a.id === l.acct ? "selected" : ""}>${A.esc(a.name)}</option>`).join("")}</select></td><td>${["debtors", "creditors"].includes(l.acct) ? `<select data-i="${i}" data-k="party" aria-label="Party">${opts(l.acct === "debtors" ? customers() : vendors(), l.party, "Choose…")}</select>` : ""}</td><td><input class="r num" type="number" step="0.01" min="0" data-i="${i}" data-k="dr" value="${A.esc(l.dr)}" aria-label="Debit"></td><td><input class="r num" type="number" step="0.01" min="0" data-i="${i}" data-k="cr" value="${A.esc(l.cr)}" aria-label="Credit"></td><td><button type="button" class="btn sm ghost" data-rl="${i}" aria-label="Remove">✕</button></td></tr>`).join(""); tot(); };
  const tot = () => { const d = j.lines.reduce((a, l) => a + (+l.dr || 0), 0), c = j.lines.reduce((a, l) => a + (+l.cr || 0), 0); A.$("#tot").innerHTML = `<span>Debit</span><b>₹${A.inr(d)}</b><span>Credit</span><b>₹${A.inr(c)}</b><span class="g">Difference</span><b class="g" style="color:${Math.abs(d - c) > 0.005 ? "var(--bad)" : "var(--ok)"}">₹${A.inr(d - c)}</b>`; };
  ln.addEventListener("input", e => { const t = e.target, i = +t.dataset.i, k = t.dataset.k; if (k === undefined) return; j.lines[i][k] = t.value; if (k === "acct") draw(); else tot(); });
  ln.addEventListener("click", e => { const x = e.target.closest("[data-rl]"); if (x) { j.lines.splice(+x.dataset.rl, 1); draw(); } });
  A.$("#addl").onclick = () => { j.lines.push({ acct: "", dr: "", cr: "" }); draw(); }; draw();
  A.$("#sv").onclick = async () => { if (!A.$("#f").reportValidity()) return; const lines = j.lines.filter(l => l.acct && (+l.dr || +l.cr)).map(l => ({ acct: l.acct, party: l.party || "", dr: +l.dr || 0, cr: +l.cr || 0 }));
    const d = lines.reduce((a, l) => a + l.dr, 0), c = lines.reduce((a, l) => a + l.cr, 0);
    if (lines.length < 2 || Math.abs(d - c) > 0.005) { A.$("#er").textContent = "Debits must equal credits, with at least two lines."; return; }
    if (lines.some(l => ["debtors", "creditors"].includes(l.acct) && !l.party)) { A.$("#er").textContent = "Pick the party for debtor / creditor lines."; return; }
    await A.put("journals", { ...j, ...A.form(), lines, status: j.status || "Active" }); A.close(); A.toast("Journal saved"); };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => A.ask("Delete journal " + j.no + "?", async () => { await A.del("journals", j.id); A.close(); });
}

/* ---------------- outstanding ---------------- */
function viewOutstanding() {
  const os = outstanding(A.S, A.CTX), t = A.today(), rec = osTab === "rec", list = (rec ? os.inv : os.bills).filter(x => x.due > 0.5), pb = partyBalances(A.S, A.CTX)[rec ? "debtors" : "creditors"];
  const parties = {}; for (const x of list) { const p = parties[x.doc.party] ||= { id: x.doc.party, b: [0, 0, 0, 0] }; p.b[bucket(ageDays(x.doc.date, t))] += x.due; }
  for (const [pid, v] of Object.entries(pb)) { const bal = rec ? v : -v; if (Math.abs(bal) > 0.5) (parties[pid] ||= { id: pid, b: [0, 0, 0, 0] }); }
  for (const p of Object.values(parties)) { p.tot = A.n2(rec ? (pb[p.id] || 0) : -(pb[p.id] || 0)); p.un = A.n2(p.tot - p.b.reduce((a, v) => a + v, 0)); }
  const rows = Object.values(parties).filter(p => Math.abs(p.tot) > 0.5 && A.match(A.PT(p.id).name)).sort((a, b) => b.tot - a.tot), T = [0, 0, 0, 0, 0, 0]; rows.forEach(p => { p.b.forEach((v, i) => T[i] += v); T[4] += p.un; T[5] += p.tot; });
  const c = v => Math.abs(v) > 0.005 ? A.inr(v) : "–";
  return A.head(rec ? "Receivables" : "Payables", (rec ? "What customers owe" : "What we owe vendors") + ", from the books. Ageing is by invoice date; opening balances and unmatched payments are shown separately.", `<button class="btn ${rec ? "pri" : ""}" data-fn="ostab" data-arg="rec">Receivables</button><button class="btn ${rec ? "" : "pri"}" data-fn="ostab" data-arg="pay">Payables</button>` + A.search("Search party…")) +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>${rec ? "Customer" : "Vendor"}</th><th class="num">0–30 days</th><th class="num">31–60</th><th class="num">61–90</th><th class="num">Over 90</th><th class="num">Opening / on account</th><th class="num">Balance ₹</th><th></th></tr></thead><tbody>${rows.map(p => `<tr><td><b>${A.esc(A.PT(p.id).name)}</b></td>${p.b.map((v, i) => `<td class="num">${v && i === 3 ? `<span class="chip bad">${A.inr(v)}</span>` : c(v)}</td>`).join("")}<td class="num">${c(p.un)}</td><td class="num"><b>${A.inr(p.tot)}</b>${p.tot < 0 ? '<span class="sub">advance</span>' : ""}</td><td class="num"><button class="btn sm" data-fn="stmt" data-arg="${A.esc(p.id)}">Statement</button></td></tr>`).join("") || A.emptyRow(8, "Nothing outstanding.")}
    ${rows.length ? `<tr><td><b>Total</b></td>${T.map(v => `<td class="num"><b>${A.inr(v)}</b></td>`).join("")}<td></td></tr>` : ""}</tbody></table></div>`;
}
function statement(pid) {
  const pt = A.PT(pid), acct = pt.type === "Vendor" ? "creditors" : "debtors", L = ledger(A.S, A.CTX, acct, pid, null, null);
  const html = `<h3 style="margin:0 0 4px">${A.esc(pt.name)}</h3><p class="note" style="margin-top:0">${A.esc(pt.gstin || "")} · statement as on ${A.dmy(A.today())}</p><div class="scroll"><table><thead><tr><th>Date</th><th>Voucher</th><th>Particulars</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead><tbody><tr><td></td><td></td><td>Opening balance</td><td></td><td></td><td class="num">${amt(L.open)}</td></tr>${L.rows.map(r => `<tr><td>${A.dmy(r.date)}</td><td>${A.esc(r.vno)}</td><td>${A.esc(r.vt)} ${A.esc(r.nar)}</td><td class="num">${r.amt > 0 ? A.inr(r.amt) : ""}</td><td class="num">${r.amt < 0 ? A.inr(-r.amt) : ""}</td><td class="num">${amt(r.bal)}</td></tr>`).join("")}<tr><td></td><td></td><td><b>Closing balance</b></td><td></td><td></td><td class="num"><b>${amt(L.close)}</b></td></tr></tbody></table></div>`;
  A.open("Statement — " + pt.name, `<div id="rep">${html}</div>`, `<button class="btn" data-x>Close</button><button class="btn" data-fn="repcsv">CSV</button><button class="btn pri" data-fn="repprint">Print / PDF</button>`);
}

/* ---------------- reports ---------------- */
const REPS = [["pl", "Profit & loss"], ["bs", "Balance sheet"], ["tb", "Trial balance"], ["ledger", "Ledger"], ["daybook", "Day book"], ["cash", "Cash & bank book"]];
function viewReports() {
  const r = range(), body = { pl: repPL, bs: repBS, tb: repTB, ledger: repLedger, daybook: repDay, cash: repCash }[rep]();
  return A.head(REPS.find(x => x[0] === rep)[1], `${A.dmy(r.from)} to ${A.dmy(r.to)} · stock valued at purchase rate`, `<div class="tools scroll" style="flex-wrap:nowrap">${REPS.map(([k, t]) => `<button class="btn sm ${k === rep ? "pri" : ""}" data-fn="rep" data-arg="${k}">${t}</button>`).join("")}</div>`) +
    `<div class="head" style="margin-top:-6px">${rangeBar()}<div class="tools"><button class="btn sm" data-fn="repcsv">Download CSV</button><button class="btn sm" data-fn="repprint">Print / PDF</button></div></div><div class="sheet scroll" id="rep">${body}</div>`;
}
const sec = (t, rows, total) => rows.length || total ? `<tr><td colspan="2"><b>${t}</b></td></tr>${rows.map(x => `<tr><td style="padding-left:24px"><button class="lnk2" data-fn="led" data-l="${A.esc(x.acct)}">${A.esc(x.name)}</button></td><td class="num">${A.inr(x.amt)}</td></tr>`).join("")}` : "";
function repPL() {
  const r = range(), p = profitLoss(A.S, A.CTX, r.from, r.to), T = p.totals;
  return `<table><tbody>${sec("Sales", p.sales)}${sec("Direct income", p.dinc)}<tr><td>Closing stock</td><td class="num">${A.inr(p.closeStock)}</td></tr><tr><td>Less: opening stock</td><td class="num">(${A.inr(p.openStock)})</td></tr>${sec("Less: purchases", p.purch)}${sec("Less: direct expenses", p.dexp)}
    <tr><td><b>Gross profit</b></td><td class="num"><b>${A.inr(p.gross)}</b></td></tr>${sec("Add: indirect income", p.iinc)}${sec("Less: indirect expenses", p.iexp)}
    <tr><td><b>Net ${p.net >= 0 ? "profit" : "loss"}</b></td><td class="num"><b style="color:${p.net < 0 ? "var(--bad)" : "var(--ok)"}">${A.inr(p.net)}</b></td></tr></tbody></table>`;
}
function repBS() {
  const b = balanceSheet(A.S, A.CTX, range().to), side = s => b.groups.filter(g => g.side === s).sort((x, y) => x.group.localeCompare(y.group));
  const col = (s, extra) => `<table><tbody>${side(s).map(g => `<tr><td colspan="2"><b>${A.esc(g.group)}</b></td></tr>${g.rows.map(r => `<tr><td style="padding-left:24px"><button class="lnk2" data-fn="led" data-l="${A.esc(r.acct)}">${A.esc(r.name)}</button></td><td class="num">${A.inr(r.amt)}</td></tr>`).join("")}`).join("")}${extra}</tbody></table>`;
  return `<div class="grid2" style="gap:0"><div><h2>Liabilities & capital</h2>${col("L", `<tr><td><b>Profit & loss account</b></td><td class="num">${A.inr(b.profit)}</td></tr>${Math.abs(b.openingDiff) > 0.005 ? `<tr><td><span class="chip bad">Difference in opening balances</span></td><td class="num">${A.inr(b.openingDiff)}</td></tr>` : ""}<tr><td><b>Total</b></td><td class="num"><b>${A.inr(b.liab)}</b></td></tr>`)}</div>
    <div><h2>Assets</h2>${col("A", `<tr><td><b>Closing stock</b></td><td class="num">${A.inr(b.stock)}</td></tr><tr><td><b>Total</b></td><td class="num"><b>${A.inr(b.assets)}</b></td></tr>`)}</div></div>`;
}
function repTB() {
  const r = range(), tb = trialBalance(A.S, A.CTX, r.from, r.to), L = new Map(accts().map(a => [a.id, a])), op = openings(A.S, A.CTX);
  const rows = tb.filter(x => x.open || x.dr || x.cr).sort((a, b) => ((L.get(a.acct) || {}).group || "").localeCompare((L.get(b.acct) || {}).group || "")), t = rows.reduce((a, x) => (a.d += x.close > 0 ? x.close : 0, a.c += x.close < 0 ? -x.close : 0, a), { d: 0, c: 0 });
  return `<table><thead><tr><th>Ledger</th><th>Group</th><th class="num">Opening</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Closing</th></tr></thead><tbody>${rows.map(x => `<tr><td><button class="lnk2" data-fn="led" data-l="${A.esc(x.acct)}">${A.esc((L.get(x.acct) || {}).name || x.acct)}</button></td><td>${A.esc((L.get(x.acct) || {}).group || "")}</td><td class="num">${amt(x.open)}</td><td class="num">${A.inr(x.dr)}</td><td class="num">${A.inr(x.cr)}</td><td class="num">${amt(x.close)}</td></tr>`).join("")}
    <tr><td>Opening stock</td><td>Stock-in-Hand</td><td class="num">${amt(op.stock)}</td><td></td><td></td><td class="num">${amt(op.stock)}</td></tr><tr><td><b>Total</b></td><td></td><td></td><td></td><td></td><td class="num"><b>Dr ${A.inr(t.d + op.stock)} · Cr ${A.inr(t.c)}</b></td></tr></tbody></table>${Math.abs(op.diff) > 0.005 ? `<p class="note" style="padding:0 12px"><span class="chip bad">Opening balances differ by ₹${A.inr(op.diff)}</span> Fix them in Ledgers & opening.</p>` : ""}`;
}
function repLedger() {
  const r = range(), L = accts(), party = ["debtors", "creditors"].includes(ledSel.acct);
  const l = ledger(A.S, A.CTX, ledSel.acct, party ? ledSel.party : "", r.from, r.to);
  return `<div class="tools" style="padding:12px"><select id="lsA" aria-label="Ledger">${L.map(a => `<option value="${A.esc(a.id)}" ${a.id === ledSel.acct ? "selected" : ""}>${A.esc(a.name)}</option>`).join("")}</select>${party ? `<select id="lsP" aria-label="Party">${opts(ledSel.acct === "debtors" ? customers() : vendors(), ledSel.party, "All parties")}</select>` : ""}</div>
    <table><thead><tr><th>Date</th><th>Voucher</th><th>Particulars</th><th class="num">Debit</th><th class="num">Credit</th><th class="num">Balance</th></tr></thead><tbody><tr><td></td><td></td><td>Opening balance</td><td></td><td></td><td class="num">${amt(l.open)}</td></tr>${l.rows.map(e => `<tr><td>${A.dmy(e.date)}</td><td>${A.esc(e.vno)}<span class="sub">${A.esc(e.vt)}</span></td><td>${A.esc(e.party ? (A.PT(e.party).name || e.party.replace(/^u:/, "")) + " · " : "")}${A.esc(e.nar)}</td><td class="num">${e.amt > 0 ? A.inr(e.amt) : ""}</td><td class="num">${e.amt < 0 ? A.inr(-e.amt) : ""}</td><td class="num">${amt(e.bal)}</td></tr>`).join("")}<tr><td></td><td></td><td><b>Closing balance</b></td><td></td><td></td><td class="num"><b>${amt(l.close)}</b></td></tr></tbody></table>`;
}
function repDay() {
  const r = range(), rows = P().filter(e => e.date >= r.from && e.date <= r.to), L = new Map(accts().map(a => [a.id, a.name]));
  return `<table><thead><tr><th>Date</th><th>Voucher</th><th>Type</th><th>Ledger</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead><tbody>${rows.map(e => `<tr><td>${A.dmy(e.date)}</td><td>${A.esc(e.vno)}</td><td>${A.esc(e.vt)}</td><td>${A.esc(L.get(e.acct) || e.acct)}${e.party ? `<span class="sub">${A.esc(A.PT(e.party).name || e.party.replace(/^u:/, ""))}</span>` : ""}</td><td class="num">${e.amt > 0 ? A.inr(e.amt) : ""}</td><td class="num">${e.amt < 0 ? A.inr(-e.amt) : ""}</td></tr>`).join("") || A.emptyRow(6, "No vouchers in this period.")}</tbody></table>`;
}
function repCash() {
  const r = range();
  return banks().map(b => { const l = ledger(A.S, A.CTX, b.id, "", r.from, r.to); return `<h2>${A.esc(b.name)}</h2><table><thead><tr><th>Date</th><th>Voucher</th><th>Particulars</th><th class="num">Receipts</th><th class="num">Payments</th><th class="num">Balance</th></tr></thead><tbody><tr><td></td><td></td><td>Opening</td><td></td><td></td><td class="num">${amt(l.open)}</td></tr>${l.rows.map(e => `<tr><td>${A.dmy(e.date)}</td><td>${A.esc(e.vno)}</td><td>${A.esc(e.nar)}</td><td class="num">${e.amt > 0 ? A.inr(e.amt) : ""}</td><td class="num">${e.amt < 0 ? A.inr(-e.amt) : ""}</td><td class="num">${amt(e.bal)}</td></tr>`).join("")}</tbody></table>`; }).join("");
}
document.addEventListener("change", e => { if (e.target.id === "lsA") { ledSel = { acct: e.target.value, party: "" }; A.render(); } if (e.target.id === "lsP") { ledSel.party = e.target.value; A.render(); } if (e.target.id === "gm") { gstMonth = e.target.value; A.render(); } });
function tableCsv(t) { if (!t) return ""; return [...t.querySelectorAll("tr")].map(tr => [...tr.cells].map(c => { const v = c.textContent.trim().replace(/\s+/g, " "); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(",")).join("\n"); }
function printReport() {
  const el = A.$("#rep"); if (!el) return; const title = A.$("#dT")?.textContent && A.$("#dlg").open ? A.$("#dT").textContent : document.querySelector("main h1")?.textContent || "Report";
  A.printHTML(`<!DOCTYPE html><html><meta charset="utf-8"><title>${A.esc(title)}</title><style>body{font:12px Arial;margin:20px}table{width:100%;border-collapse:collapse;margin-bottom:12px}td,th{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left}.num{text-align:right}button{border:0;background:none;font:inherit;padding:0}.sub{display:block;color:#666;font-size:11px}select,.tools{display:none}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}</style><body><h2 style="margin:0">${A.esc(A.CO.name)}</h2><h3 style="margin:4px 0 12px">${A.esc(title)} ${A.$("#dlg").open ? "" : "· " + A.dmy(range().from) + " to " + A.dmy(range().to)}</h3>${el.innerHTML}</body></html>`);
}

/* ---------------- GST returns ---------------- */
function viewGstr() {
  const m = gstMonth || A.today().slice(0, 7), [y, mo] = m.split("-").map(Number), from = m + "-01", to = m + "-" + String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0"), g = gstSummary(A.S, A.CTX, from, to);
  const months = [...Array(12)].map((_, i) => { const d = new Date(Date.UTC(y, mo - 1 - i, 1)); return d.toISOString().slice(0, 7); });
  return A.head("GST returns", "Figures for GSTR-1 and GSTR-3B from invoices, bills and expenses. Check against the GST portal before filing.", `<select id="gm" aria-label="Month">${months.map(x => `<option ${x === m ? "selected" : ""}>${x}</option>`).join("")}</select><button class="btn" data-fn="gstcsv" data-arg="b2b">GSTR-1 B2B CSV</button><button class="btn" data-fn="gstcsv" data-arg="hsn">HSN summary CSV</button>`) +
    `<div class="kpis"><div class="kpi"><span>Outward taxable value</span><b>₹${A.inr(g.out.tx)}</b><small>${g.b2b.length} invoices</small></div><div class="kpi"><span>Output tax</span><b>₹${A.inr(g.out.c + g.out.s + g.out.i)}</b><small>CGST ${A.inr(g.out.c)} · SGST ${A.inr(g.out.s)} · IGST ${A.inr(g.out.i)}</small></div><div class="kpi"><span>Input tax credit</span><b>₹${A.inr(g.itc.c + g.itc.s + g.itc.iTotal)}</b><small>incl. import IGST ${A.inr(g.itc.import)}</small></div><div class="kpi"><span>Net payable (before set-off rules)</span><b>₹${A.inr(Math.max(0, g.net.c + g.net.s + g.net.i))}</b><small>CGST ${A.inr(g.net.c)} · SGST ${A.inr(g.net.s)} · IGST ${A.inr(g.net.i)}</small></div></div>
    <div class="sheet scroll" id="rep"><h2>GSTR-3B summary</h2><table><thead><tr><th>Section</th><th class="num">Taxable</th><th class="num">IGST</th><th class="num">CGST</th><th class="num">SGST</th></tr></thead><tbody><tr><td>3.1(a) Outward taxable supplies</td><td class="num">${A.inr(g.out.tx)}</td><td class="num">${A.inr(g.out.i)}</td><td class="num">${A.inr(g.out.c)}</td><td class="num">${A.inr(g.out.s)}</td></tr><tr><td>4(A)(1) Import of goods</td><td></td><td class="num">${A.inr(g.itc.import)}</td><td></td><td></td></tr><tr><td>4(A)(5) All other ITC</td><td></td><td class="num">${A.inr(g.itc.i)}</td><td class="num">${A.inr(g.itc.c)}</td><td class="num">${A.inr(g.itc.s)}</td></tr></tbody></table>
    <h2>GSTR-1 B2B invoices</h2><table class="stack"><thead><tr><th>GSTIN</th><th>Customer</th><th>Invoice</th><th>Date</th><th class="num">Value</th><th>POS</th><th class="num">Taxable</th><th class="num">Tax</th><th>IRN</th></tr></thead><tbody>${g.b2b.map(({ d, c }) => `<tr><td>${A.esc(c.pt.gstin)}</td><td>${A.esc(c.pt.name)}</td><td>${A.esc(d.no)}</td><td>${A.dmy(d.date)}</td><td class="num">${A.inr(c.total)}</td><td>${A.esc(c.pt.st)}</td><td class="num">${A.inr(c.ass)}</td><td class="num">${A.inr(c.cg + c.sg + c.ig)}</td><td>${d.irn ? A.chip("Generated") : A.chip("Due")}</td></tr>`).join("") || A.emptyRow(9, "No invoices this month.")}</tbody></table>
    <h2>HSN summary</h2><table><thead><tr><th>HSN</th><th>UQC</th><th class="num">Qty</th><th class="num">Rate %</th><th class="num">Taxable</th><th class="num">IGST</th><th class="num">CGST</th><th class="num">SGST</th></tr></thead><tbody>${g.hsn.map(h => `<tr><td>${A.esc(h.hsn)}</td><td>${A.esc(h.uqc)}</td><td class="num">${A.qty(h.qty)}</td><td class="num">${h.rate}</td><td class="num">${A.inr(h.tx)}</td><td class="num">${A.inr(h.i)}</td><td class="num">${A.inr(h.c)}</td><td class="num">${A.inr(h.s)}</td></tr>`).join("") || A.emptyRow(8, "—")}</tbody></table></div>`;
}
function gstCsv(k) {
  const m = gstMonth || A.today().slice(0, 7), [y, mo] = m.split("-").map(Number), g = gstSummary(A.S, A.CTX, m + "-01", m + "-" + String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0"));
  const q = v => { v = String(v ?? ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const rows = k === "b2b" ? [["GSTIN/UIN of Recipient", "Receiver Name", "Invoice Number", "Invoice date", "Invoice Value", "Place Of Supply", "Reverse Charge", "Applicable % of Tax Rate", "Invoice Type", "E-Commerce GSTIN", "Rate", "Taxable Value", "Cess Amount"],
    ...g.b2b.flatMap(({ d, c }) => { const by = {}; c.lines.forEach(l => { by[l.g] = (by[l.g] || 0) + l.tx; }); const [yy, mm, dd] = d.date.split("-"); return Object.entries(by).map(([rate, tx]) => [c.pt.gstin, c.pt.name, d.no, `${dd}-${MON[+mm - 1]}-${yy}`, c.total, `${c.pt.st}-${A.STATES[c.pt.st] || ""}`, "N", "", "Regular B2B", "", rate, A.n2(tx), 0]); })]
    : [["HSN", "Description", "UQC", "Total Quantity", "Total Value", "Rate", "Taxable Value", "Integrated Tax Amount", "Central Tax Amount", "State/UT Tax Amount", "Cess Amount"], ...g.hsn.map(h => [h.hsn, h.desc, h.uqc + "-NUMBERS", h.qty, h.val, h.rate, h.tx, h.i, h.c, h.s, 0])];
  A.save(`GSTR1_${k}_${m}.csv`, rows.map(r => r.map(q).join(",")).join("\n"));
}

/* ---------------- chart of accounts & opening ---------------- */
function viewCoa() {
  const t = A.today(), tb = trialBalance(A.S, A.CTX, null, t), bal = id => (tb.find(r => r.acct === id) || {}).close || 0, op = openings(A.S, A.CTX);
  const L = accts().filter(a => A.match(a.name, a.group)), byG = {}; L.forEach(a => (byG[a.group] ||= []).push(a));
  return A.head("Ledgers & opening balances", `Books start on ${A.dmy(A.S.settings.booksFrom || "2026-12-01")}. ${Math.abs(op.diff) > 0.005 ? `<span class="chip bad">Opening balances differ by ₹${A.inr(op.diff)}</span>` : `<span class="chip ok">Opening balances tally</span>`}`,
    A.search("Search ledger…") + `<button class="btn" data-fn="opening">Opening balances & start date</button><button class="btn pri" data-fn="acct">New ledger</button>`) +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Ledger</th><th>Group</th><th class="num">Opening</th><th class="num">Balance today</th><th></th></tr></thead><tbody>${GROUPS.filter(g => byG[g[0]]).map(g => `<tr><td colspan="5"><b>${A.esc(g[0])}</b></td></tr>` + byG[g[0]].map(a => `<tr><td style="padding-left:24px">${A.esc(a.name)}${a.system ? ' <span class="chip">built-in</span>' : ""}</td><td>${A.esc(a.group)}</td><td class="num">${amt(+a.opening || (a.id === "debtors" || a.id === "creditors" ? op.byAcct[a.id] || 0 : 0))}</td><td class="num">${amt(bal(a.id))}</td><td class="num"><button class="btn sm" data-fn="led" data-l="${A.esc(a.id)}">Ledger</button> <button class="btn sm" data-fn="acct" data-arg="${A.esc(a.id)}">Edit</button></td></tr>`).join("")).join("")}</tbody></table></div>
    <p class="note">Opening stock ₹${A.inr(op.stock)} comes from opening quantities × purchase rate in the Parts Master.</p>`;
}
function acctForm(a) {
  const isNew = !a; a = a ? { ...a } : { group: "Indirect Expenses" }; const party = ["debtors", "creditors"].includes(a.id);
  A.open(isNew ? "New ledger" : "Ledger — " + a.name, `<form id="f" class="form">${A.F("name", "Name *", a.name, "text", "required")}${a.system ? `<label>Group<input value="${A.esc(a.group)}" disabled></label>` : A.SEL("group", "Group *", a.group, GROUPS.map(g => [g[0], g[0]]))}
    ${party ? `<p class="note wide">Opening balances for customers and vendors are entered per party, under Opening balances.</p>` : `${A.F("opening", "Opening balance ₹", Math.abs(+a.opening || 0) || "", "number", 'step="0.01" min="0"')}${A.SEL("side", "Dr / Cr", (+a.opening || 0) < 0 ? "cr" : "dr", [["dr", "Debit (asset / expense)"], ["cr", "Credit (liability / income)"]])}`}
    <span id="bk" style="display:contents"></span></form><div class="err" id="er"></div>`,
    `${!isNew && !a.system ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button><button class="btn pri" id="sv">Save</button>`);
  const f = A.$("#f"), bk = () => { const g = f.group ? f.group.value : a.group; A.$("#bk").innerHTML = g === "Bank Accounts" ? `${A.F("bank", "Bank & branch", a.bank)}${A.F("accno", "Account number", a.accno)}${A.F("ifsc", "IFSC", a.ifsc)}` : ""; }; if (f.group) f.group.onchange = bk; bk();
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; const v = Object.fromEntries(new FormData(f)), o = { ...a, ...v };
    if (!party) o.opening = (+v.opening || 0) * (v.side === "cr" ? -1 : 1); delete o.side; if (!o.id) o.id = "l-" + Date.now().toString(36); if (a.system) o.group = a.group;
    await A.put("accounts", o); A.close(); A.toast("Ledger saved"); };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => { if (postings(A.S, A.CTX).some(e => e.acct === a.id)) { A.$("#er").textContent = "This ledger has entries, so it can’t be deleted."; return; } A.ask("Delete ledger " + a.name + "?", async () => { if (A.S.accounts.some(x => x.id === a.id)) await A.del("accounts", a.id); else await A.put("accounts", { ...a, hidden: true }); A.close(); }); };
}
function openingForm() {
  const cs = A.S.parties.slice().sort((a, b) => a.name.localeCompare(b.name));
  A.open("Opening balances", `<p class="note" style="margin-top:0">Enter balances from Tally as on the day before your books start. Customers owe you (Dr); you owe vendors (Cr).</p>
    <form id="f" class="form">${A.F("booksFrom", "Books start date *", A.S.settings.booksFrom || "2026-12-01", "date", "required")}</form>
    <div class="sec">Customers & vendors</div><div class="scroll"><table class="lines"><thead><tr><th>Party</th><th>Type</th><th class="num">Opening ₹</th><th>Dr / Cr</th></tr></thead><tbody>${cs.map(p => `<tr><td>${A.esc(p.name)}</td><td>${A.esc(p.type)}</td><td><input class="r num ob" type="number" step="0.01" min="0" data-id="${A.esc(p.id)}" value="${Math.abs(+p.opening || 0) || ""}" aria-label="Opening for ${A.esc(p.name)}"></td><td><select class="os" data-id="${A.esc(p.id)}" aria-label="Side"><option value="dr" ${(+p.opening || 0) >= 0 && p.type !== "Vendor" ? "selected" : ""}>Dr</option><option value="cr" ${(+p.opening || 0) < 0 || (!p.opening && p.type === "Vendor") ? "selected" : ""}>Cr</option></select></td></tr>`).join("") || A.emptyRow(4, "Add customers and vendors first.")}</tbody></table></div>
    <p class="note">Bank, cash, capital, loans and other ledgers: set their opening on each ledger (Edit). Stock comes from the Parts Master.</p><div class="err" id="er"></div>`,
    `<button class="btn" data-x>Close</button><button class="btn pri" id="sv">Save</button>`);
  A.$("#sv").onclick = async () => { if (!A.$("#f").reportValidity()) return; const bf = A.$("#f").booksFrom.value;
    if (bf !== A.S.settings.booksFrom) { await A.api("settings", { settings: { booksFrom: bf } }); A.S.settings.booksFrom = bf; }
    for (const i of document.querySelectorAll(".ob")) { const p = A.S.parties.find(x => x.id === i.dataset.id), side = document.querySelector(`.os[data-id="${CSS.escape(i.dataset.id)}"]`).value, v = (+i.value || 0) * (side === "cr" ? -1 : 1);
      if ((+p.opening || 0) !== v) await A.put("parties", { ...p, opening: v }); }
    A.close(); A.toast("Opening balances saved"); A.render(); };
}
