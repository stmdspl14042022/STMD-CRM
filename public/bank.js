// Bank statements: weekly Excel/CSV upload, automatic matching with the books, and bank reconciliation (BRS).
import { readSheet, detect, extract } from "./xlsx-lite.js";
import { allAccounts, postings, ledger, outstanding } from "./books-core.js";
import { makeMatcher, modeOf } from "./bank-match.js";
import { receiptForm, paymentForm } from "./books.js";

let A, acct = "", tab = "match";
export function init(app) {
  A = app;
  A.VIEWS.push({ k: "bank", t: "Bank statements", g: "Books", need: "bankst", roles: ["admin", "accounts"], o: 60 });
  A.R.bank = view;
  Object.assign(A.fns, {
    btab: t => { tab = t; A.render(); }, bupload: () => upload(), baccept: id => accept(id), ballaccept: () => acceptAll(), brec: id => record(id),
    bignore: id => setStatus(id, "Ignored"), bundo: id => setStatus(id, "Unmatched", true), bdelbatch: b => delBatch(b), bauto: () => autoPost()
  });
  document.addEventListener("change", e => { if (e.target.id === "bacct") { acct = e.target.value; A.render(); } });
  const old = A.badges; A.badges = () => ({ ...(old ? old() : {}), bank: A.canR("bankst") ? A.S.bankst.filter(l => l.status === "Unmatched").length : 0 });
}
const banks = () => allAccounts(A.S).filter(a => a.group === "Bank Accounts");
const key = l => [l.acct, l.date, l.wd, l.dep, (l.ref || "").toLowerCase(), (l.desc || "").toLowerCase().slice(0, 40)].join("|");

/* book side: every voucher that touched this bank ledger, netted per voucher (Dr + = money in) */
function vouchers() {
  const m = new Map();
  for (const e of postings(A.S, A.CTX)) { if (e.acct !== acct) continue; const k = e.src + ":" + e.id, v = m.get(k) || { key: k, src: e.src, id: e.id, vno: e.vno, vt: e.vt, date: e.date, amt: 0, nar: e.nar }; v.amt = A.n2(v.amt + e.amt); m.set(k, v); }
  for (const v of m.values()) { const d = (A.S[v.src] || []).find(x => x.id === v.id) || {}; v.ref = d.ref || ""; v.party = d.party ? A.PT(d.party).name : d.payee || ""; }
  return [...m.values()].filter(v => Math.abs(v.amt) >= 0.005);
}
const words = s => (s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(w => w.length >= 4 && !/^(private|limited|india|pvt|ltd|the|and|industries|enterprises|traders)$/.test(w));
function suggestAll(lines, vs) {
  const used = new Set(lines.filter(l => l.match).map(l => l.match.key)), out = {};
  for (const l of lines.filter(l => l.status === "Unmatched").sort((a, b) => a.date.localeCompare(b.date))) {
    const amt = l.dep ? l.dep : -l.wd, desc = (l.desc + " " + l.ref).toLowerCase();
    let best = null, bs = 1e9;
    for (const v of vs) {
      if (used.has(v.key) || Math.abs(v.amt - amt) > 0.5) continue;
      const dd = Math.abs((Date.parse(v.date) - Date.parse(l.date)) / 864e5); if (dd > 10) continue;
      let sc = dd; if (v.ref && v.ref.length >= 4 && desc.includes(v.ref.toLowerCase())) sc -= 20; if (words(v.party).some(w => desc.includes(w))) sc -= 5;
      if (sc < bs) { bs = sc; best = v; }
    }
    if (best) { out[l.id] = best; used.add(best.key); }
  }
  return out;
}

function view() {
  const B = banks(); if (!B.length) return A.head("Bank statements", "Add a ledger in the Bank Accounts group first (Books → Ledgers & opening).", "");
  if (!B.some(b => b.id === acct)) acct = B[0].id;
  const lines = A.S.bankst.filter(l => l.acct === acct && l.status !== "Deleted").sort((a, b) => (b.date + (b.seq ?? 0)).localeCompare(a.date + (a.seq ?? 0)));
  const vs = vouchers(), sug = suggestAll(lines, vs), matched = new Set(lines.filter(l => l.match).map(l => l.match.key));
  const un = lines.filter(l => l.status === "Unmatched"), done = lines.filter(l => l.status === "Matched" || l.status === "Ignored");
  const last = lines.filter(l => l.bal != null).sort((a, b) => a.date.localeCompare(b.date) || (a.seq ?? 0) - (b.seq ?? 0)).pop(), asOn = last?.date || A.today();
  const bookBal = ledger(A.S, A.CTX, acct, "", null, asOn).close, first = lines.length ? lines.reduce((a, l) => l.date < a ? l.date : a, lines[0].date) : asOn;
  const notInBank = vs.filter(v => !matched.has(v.key) && v.date <= asOn && v.date >= (A.S.settings.booksFrom || "2000-01-01"));
  const amt = v => A.inr(v), cnt = n => n ? `<em class="cnt">${n}</em>` : "";
  const batches = [...new Set(lines.map(l => l.batch))].map(b => { const ls = lines.filter(l => l.batch === b); return { b, file: ls[0].file, at: ls[0].at, n: ls.length }; }).sort((a, b) => (b.at || "").localeCompare(a.at || "")).slice(0, 5);
  let body = "";
  const plan = tab === "match" ? autoPlan(lines, sug) : { items: [] };
  if (tab === "match") body = `${plan.items.length ? `<p class="note" style="margin-top:0">${plan.items.length} line(s) not in the books name a party or ledger in the narration. <button class="btn sm pri" data-fn="bauto">Post them to the ledgers automatically</button></p>` : ""}${Object.keys(sug).length ? `<p class="note" style="margin-top:0">${Object.keys(sug).length} line(s) have a likely match in the books. <button class="btn sm pri" data-fn="ballaccept">Accept all suggested</button></p>` : ""}
    <table class="stack"><thead><tr><th>Date</th><th>Narration</th><th class="num">Withdrawal</th><th class="num">Deposit</th><th>Match in books</th><th></th></tr></thead><tbody>${un.map(l => { const s = sug[l.id];
      return `<tr><td>${A.dmy(l.date)}</td><td>${A.esc(l.desc)}${l.ref ? `<span class="sub">Ref ${A.esc(l.ref)}</span>` : ""}</td><td class="num">${l.wd ? amt(l.wd) : ""}</td><td class="num">${l.dep ? amt(l.dep) : ""}</td><td>${s ? `<b>${A.esc(s.vno)}</b> · ${A.esc(s.vt)}<span class="sub">${A.dmy(s.date)} · ${A.esc(s.party || s.nar)}</span>` : plan.by[l.id] ? `<span class="chip">Auto: ${A.esc(plan.by[l.id].name)}</span><span class="sub">${plan.by[l.id].kind === "party" ? "Party ledger" : "Ledger"}</span>` : '<span class="chip warn">Not in books</span>'}</td>
        <td class="num" style="white-space:nowrap">${s ? `<button class="btn sm pri" data-fn="baccept" data-arg="${A.esc(l.id)}">Accept</button> ` : `<button class="btn sm pri" data-fn="brec" data-arg="${A.esc(l.id)}">${l.dep ? "Record receipt" : "Record payment"}</button> `}<button class="btn sm ghost" data-fn="bignore" data-arg="${A.esc(l.id)}">Ignore</button></td></tr>`; }).join("") || A.emptyRow(6, lines.length ? "Every line is matched." : "Upload this week’s statement to start.")}</tbody></table>`;
  if (tab === "done") body = `<table class="stack"><thead><tr><th>Date</th><th>Narration</th><th class="num">Withdrawal</th><th class="num">Deposit</th><th>Matched to</th><th></th></tr></thead><tbody>${done.slice(0, 300).map(l => `<tr><td>${A.dmy(l.date)}</td><td>${A.esc(l.desc)}</td><td class="num">${l.wd ? amt(l.wd) : ""}</td><td class="num">${l.dep ? amt(l.dep) : ""}</td><td>${l.status === "Ignored" ? A.chip("Ignored") : `<b>${A.esc(l.match.vno)}</b>`}</td><td class="num"><button class="btn sm ghost" data-fn="bundo" data-arg="${A.esc(l.id)}">Undo</button></td></tr>`).join("") || A.emptyRow(6, "Nothing matched yet.")}</tbody></table>`;
  if (tab === "books") body = `<p class="note" style="margin-top:0">Entries in the books for this bank that don’t appear in any uploaded statement yet — usually cheques not yet presented or deposits not yet credited.</p><table class="stack"><thead><tr><th>Date</th><th>Voucher</th><th>Party / narration</th><th class="num">Payment</th><th class="num">Receipt</th><th class="num">Days</th></tr></thead><tbody>${notInBank.sort((a, b) => a.date.localeCompare(b.date)).map(v => `<tr><td>${A.dmy(v.date)}</td><td><b>${A.esc(v.vno)}</b><span class="sub">${A.esc(v.vt)}</span></td><td>${A.esc(v.party || v.nar)}</td><td class="num">${v.amt < 0 ? amt(-v.amt) : ""}</td><td class="num">${v.amt > 0 ? amt(v.amt) : ""}</td><td class="num">${Math.round((Date.parse(asOn) - Date.parse(v.date)) / 864e5)}</td></tr>`).join("") || A.emptyRow(6, "Everything in the books is in the bank statement.")}</tbody></table>`;
  if (tab === "brs") { const payNot = notInBank.filter(v => v.amt < 0).reduce((a, v) => a - v.amt, 0), recNot = notInBank.filter(v => v.amt > 0).reduce((a, v) => a + v.amt, 0), bCr = un.reduce((a, l) => a + l.dep, 0), bDr = un.reduce((a, l) => a + l.wd, 0), calc = A.n2(bookBal + payNot - recNot + bCr - bDr);
    body = `<table><tbody><tr><td><b>Balance as per books</b> on ${A.dmy(asOn)}</td><td class="num"><b>${amt(bookBal)}</b></td></tr><tr><td>Add: payments entered in books, not yet in bank</td><td class="num">${amt(payNot)}</td></tr><tr><td>Less: receipts entered in books, not yet in bank</td><td class="num">(${amt(recNot)})</td></tr><tr><td>Add: bank credits not yet in books</td><td class="num">${amt(bCr)}</td></tr><tr><td>Less: bank debits not yet in books (charges, auto-debits…)</td><td class="num">(${amt(bDr)})</td></tr>
      <tr><td><b>Balance as per bank (calculated)</b></td><td class="num"><b>${amt(calc)}</b></td></tr><tr><td>Balance as per bank statement</td><td class="num">${last ? amt(last.bal) : "—"}</td></tr><tr><td><b>Difference</b></td><td class="num"><b style="color:${last && Math.abs(calc - last.bal) > 0.5 ? "var(--bad)" : "var(--ok)"}">${last ? amt(calc - last.bal) : "—"}</b></td></tr></tbody></table>
      <p class="note">A difference usually means a missing statement week, an opening balance that doesn’t match the bank, or a line ignored by mistake.</p>`; }
  return A.head("Bank statements", "Upload the bank’s Excel or CSV each week. Lines are matched with receipts and payments in the books; anything missing can be recorded in one click.",
    `<select id="bacct" aria-label="Bank account">${B.map(b => `<option value="${A.esc(b.id)}" ${b.id === acct ? "selected" : ""}>${A.esc(b.name)}</option>`).join("")}</select><a class="btn" href="/STMD_Bank_Statement_Template.xlsx" download>Template</a><button class="btn pri" data-fn="bupload">Upload statement</button>`) +
    `<div class="kpis"><div class="kpi"><span>Bank balance (statement)</span><b>${last ? "₹" + amt(last.bal) : "—"}</b><small>${last ? "on " + A.dmy(last.date) : "no balance column yet"}</small></div><div class="kpi"><span>Books balance, same day</span><b>₹${amt(bookBal)}</b><small>${A.esc((B.find(b => b.id === acct) || {}).name || "")}</small></div><div class="kpi"><span>Lines to match</span><b style="color:${un.length ? "var(--warn)" : "var(--ok)"}">${un.length}</b><small>${lines.length} lines uploaded since ${A.dmy(first)}</small></div><div class="kpi"><span>In books, not in bank</span><b>${notInBank.length}</b><small>₹${amt(notInBank.reduce((a, v) => a + Math.abs(v.amt), 0))}</small></div></div>
    <div class="sheet"><div class="dtabs scroll" role="tablist">${[["match", "To match", un.length], ["done", "Matched", 0], ["books", "In books, not in bank", notInBank.length], ["brs", "Reconciliation (BRS)", 0]].map(([k, l, n]) => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}" data-fn="btab" data-arg="${k}">${l}${cnt(n)}</button>`).join("")}</div><div class="dbody scroll">${body}</div></div>
    ${batches.length ? `<p class="note">Recent uploads: ${batches.map(b => `${A.esc(b.file || "file")} (${b.n} lines, ${A.dmy((b.at || "").slice(0, 10))}) <button class="lnk2" data-fn="bdelbatch" data-arg="${A.esc(b.b)}">remove</button>`).join(" · ")}</p>` : ""}`;
}

/* ---- upload ---- */
function upload() {
  A.open("Upload bank statement", `<p class="note" style="margin-top:0">Excel (.xlsx, .xls) or CSV, as downloaded from the bank or in the STMD template. Columns are recognised automatically: Date, Narration, Cheque/Ref no., Withdrawal, Deposit, Balance.</p>
    <form id="f" class="form">${A.SEL("acct", "Bank account *", acct, banks().map(b => [b.id, b.name]))}<label>Statement file *<input type="file" id="bf" accept=".xlsx,.xls,.csv" required></label></form><div id="bp"></div><div class="err" id="er"></div>`,
    `<button class="btn" data-x>Cancel</button><button class="btn pri" id="sv" disabled>Import</button>`);
  let rows = null, det = null, lines = [];
  const preview = () => {
    const hdr = (rows[det.header] || []).map((c, i) => [i, (c ?? "").toString() || "Column " + (i + 1)]);
    const sel = (k, l) => `<label>${l}<select data-k="${k}"><option value="">—</option>${hdr.map(([i, n]) => `<option value="${i}" ${det.map[k] === i ? "selected" : ""}>${A.esc(n)}</option>`).join("")}</select></label>`;
    lines = extract(rows, det.header, det.map); const ex = new Set(A.S.bankst.filter(l => l.status !== "Deleted").map(key)), ac = A.$("#f").acct.value;
    lines.forEach(l => { l.acct = ac; l.dup = ex.has(key(l)); }); const fresh = lines.filter(l => !l.dup);
    A.$("#bp").innerHTML = `<div class="sec">Columns found (header on row ${det.header + 1})</div><div class="form" id="bm">${sel("date", "Date")}${sel("desc", "Narration")}${sel("ref", "Cheque / ref no.")}${sel("wd", "Withdrawal")}${sel("dep", "Deposit")}${sel("bal", "Balance")}</div>
      <div class="kpis" style="margin-top:12px"><div class="kpi"><span>Lines read</span><b>${lines.length}</b><small>${lines.length ? A.dmy(lines.reduce((a, l) => l.date < a ? l.date : a, lines[0].date)) + " to " + A.dmy(lines.reduce((a, l) => l.date > a ? l.date : a, lines[0].date)) : ""}</small></div><div class="kpi"><span>Deposits</span><b>₹${A.inrK(lines.reduce((a, l) => a + l.dep, 0))}</b></div><div class="kpi"><span>Withdrawals</span><b>₹${A.inrK(lines.reduce((a, l) => a + l.wd, 0))}</b></div><div class="kpi"><span>New / already uploaded</span><b>${fresh.length} / ${lines.length - fresh.length}</b></div></div>
      <div class="scroll"><table class="lines"><thead><tr><th>Date</th><th>Narration</th><th>Ref</th><th class="num">Withdrawal</th><th class="num">Deposit</th><th class="num">Balance</th></tr></thead><tbody>${lines.slice(0, 8).map(l => `<tr${l.dup ? ' style="opacity:.5"' : ""}><td>${A.dmy(l.date)}</td><td>${A.esc(l.desc.slice(0, 60))}</td><td>${A.esc(l.ref)}</td><td class="num">${l.wd ? A.inr(l.wd) : ""}</td><td class="num">${l.dep ? A.inr(l.dep) : ""}</td><td class="num">${l.bal != null ? A.inr(l.bal) : ""}</td></tr>`).join("")}</tbody></table></div>${lines.length > 8 ? `<p class="note">…and ${lines.length - 8} more.</p>` : ""}`;
    A.$("#bm").onchange = e => { const k = e.target.dataset.k; det.map[k] = e.target.value === "" ? undefined : +e.target.value; preview(); };
    A.$("#sv").disabled = !fresh.length; A.$("#sv").textContent = fresh.length ? `Import ${fresh.length} lines` : "Nothing new to import";
  };
  A.$("#bf").onchange = async e => { const file = e.target.files[0]; A.$("#er").textContent = ""; A.$("#bp").innerHTML = '<p class="note">Reading…</p>'; A.$("#sv").disabled = true;
    try { rows = await readSheet(file); det = detect(rows);
      if (!det) { A.$("#bp").innerHTML = ""; A.$("#er").textContent = "Couldn’t find the Date / Withdrawal / Deposit columns. Use the STMD template, or make sure the header row has those words."; return; }
      det.file = file.name; preview(); } catch (err) { A.$("#bp").innerHTML = ""; A.$("#er").textContent = err.message || String(err); } };
  A.$("#f").acct.onchange = () => { if (rows && det) preview(); };
  A.$("#sv").onclick = async () => { const ac = A.$("#f").acct.value, batch = Date.now().toString(36), at = new Date().toISOString();
    const docs = lines.filter(l => !l.dup).map((l, i) => ({ acct: ac, date: l.date, desc: l.desc, ref: l.ref, wd: l.wd, dep: l.dep, bal: l.bal, status: "Unmatched", batch, file: det.file, at, seq: i }));
    A.$("#sv").disabled = true; A.$("#sv").textContent = "Importing…";
    try { const r = await A.api("bulk", { col: "bankst", docs }); r.docs.forEach(d => A.upsert("bankst", d)); acct = ac; tab = "match"; A.close(); A.render(); A.toast(`${docs.length} statement lines imported`); autoPost(true); }
    catch (err) { A.$("#er").textContent = err.message; A.$("#sv").disabled = false; } };
}

/* ---- matching actions ---- */
const line = id => A.S.bankst.find(l => l.id === id);
async function accept(id) { const l = line(id), lines = A.S.bankst.filter(x => x.acct === l.acct && x.status !== "Deleted"); acct = l.acct; const s = suggestAll(lines, vouchers())[id]; if (!s) { A.toast("No match found"); return; }
  await A.put("bankst", { ...l, status: "Matched", match: { key: s.key, src: s.src, id: s.id, vno: s.vno } }); }
async function acceptAll() { const lines = A.S.bankst.filter(x => x.acct === acct && x.status !== "Deleted"), sug = suggestAll(lines, vouchers());
  const docs = Object.entries(sug).map(([id, s]) => ({ ...line(id), status: "Matched", match: { key: s.key, src: s.src, id: s.id, vno: s.vno } }));
  if (!docs.length) return; const r = await A.api("bulk", { col: "bankst", docs }); r.docs.forEach(d => A.upsert("bankst", d)); A.render(); A.toast(`${docs.length} lines matched`); }
async function setStatus(id, status, clear) { const l = line(id), d = { ...l, status }; if (clear) delete d.match; await A.put("bankst", d); }
async function delBatch(b) { const ls = A.S.bankst.filter(l => l.batch === b); A.ask(`Remove ${ls.length} lines from this upload? Matches on them are removed too; the receipts and payments stay in the books.`, async () => {
  const r = await A.api("bulk", { col: "bankst", docs: ls.map(l => ({ ...l, status: "Deleted" })) }); r.docs.forEach(d => A.upsert("bankst", d)); A.close(); A.render(); }); }
function guessParty(desc, type) { const d = (desc || "").toLowerCase(); return A.S.parties.filter(p => (type === "c" ? p.type !== "Vendor" : p.type !== "Customer")).find(p => words(p.name).some(w => d.includes(w)))?.id || ""; }
function guessLedger(desc) { const d = (desc || "").toLowerCase();
  return /chg|charge|fee|commission|sms|gst on|amc|ledger fol/.test(d) ? "x-bank-charges" : /epfo|\bpf\b|provident/.test(d) ? "pf-payable" : /esic/.test(d) ? "esi-payable" : /\btds\b|income tax|cbdt|oltas/.test(d) ? "tds-payable" : /salary|sal\b|payroll/.test(d) ? "salary-payable" : /rent/.test(d) ? "x-rent" : /electric|power|discom|uppcl|npcl/.test(d) ? "x-electricity" : /airtel|jio|vodafone|bsnl|internet|broadband/.test(d) ? "x-telephone-internet" : ""; }
function record(id) {
  const l = line(id), mode = /neft/i.test(l.desc) ? "NEFT" : /rtgs/i.test(l.desc) ? "RTGS" : /imps/i.test(l.desc) ? "IMPS" : /upi/i.test(l.desc) ? "UPI" : /chq|cheque|clg/i.test(l.desc) ? "Cheque" : "NEFT";
  const after = async saved => { await A.put("bankst", { ...l, status: "Matched", match: { key: (l.dep ? "receipts:" : "payments:") + saved.id, src: l.dep ? "receipts" : "payments", id: saved.id, vno: saved.no } }); };
  if (l.dep) receiptForm(null, { date: l.date, acct: l.acct, amount: l.dep, ref: l.ref, mode, party: guessParty(l.desc, "c"), notes: l.desc.slice(0, 200), after });
  else { const v = guessParty(l.desc, "v"); paymentForm(null, v ? { date: l.date, acct: l.acct, kind: "vendor", party: v, amount: l.wd, ref: l.ref, mode, notes: l.desc.slice(0, 200), after }
    : { date: l.date, acct: l.acct, kind: "account", to: guessLedger(l.desc), payee: l.desc.slice(0, 60), taxable: l.wd, gst: 0, ref: l.ref, mode, notes: l.desc.slice(0, 200), after }); }
}

/* ---- automatic posting: the party / ledger named in the narration gets the receipt or payment ---- */
function matcher(bank) {
  const L = allAccounts(A.S).filter(a => !["debtors", "creditors"].includes(a.id) && a.id !== bank);
  return makeMatcher(A.S.parties.map(p => ({ id: p.id, name: p.name, type: p.type })), L);
}
function autoPlan(lines, sug) {
  const m = matcher(acct), items = [], by = {}, review = [];
  for (const l of lines.filter(l => l.status === "Unmatched" && !sug[l.id])) { const t = m(l.desc); if (t && !t.ambiguous) { items.push({ l, t }); by[l.id] = t; } else review.push(l); }
  return { items, by, review };
}
function numberer() { const nx = {}; return (col, date) => { const n = A.nextNo(col, date), k = col + "|" + n.replace(/\d+$/, ""); if (nx[k] == null) nx[k] = +n.match(/(\d+)$/)[1]; else nx[k]++; return n.replace(/\d+$/, String(nx[k]).padStart(4, "0")); }; }
function buildDocs(items) {
  const no = numberer(), out = { receipts: [], payments: [], journals: [] }, links = [], os = outstanding(A.S, A.CTX), open = {};
  for (const x of [...os.inv.map(i => ["inv", i]), ...os.bills.map(b => ["bill", b])]) { const [k, i] = x; if (i.due > 0.005) (open[k + i.doc.party] ||= []).push({ id: i.doc.id, date: i.doc.date, due: i.due }); }
  Object.values(open).forEach(a => a.sort((p, q) => p.date.localeCompare(q.date)));
  const alloc = (k, party, amt) => { const r = []; for (const o of open[k + party] || []) { if (amt < 0.005) break; const v = A.n2(Math.min(amt, o.due)); if (v > 0) { r.push({ id: o.id, amt: v }); o.due = A.n2(o.due - v); amt = A.n2(amt - v); } } return r; };
  const id = () => crypto.randomUUID();
  for (const { l, t } of [...items].sort((a, b) => a.l.date.localeCompare(b.l.date) || (a.l.seq ?? 0) - (b.l.seq ?? 0))) {
    const base = { date: l.date, ref: l.ref || "", notes: l.desc.slice(0, 200), status: "Active", auto: "bank" }, amt = l.dep || l.wd;
    let col, d;
    if (t.kind === "party" && l.dep && t.type !== "Vendor") { col = "receipts"; d = { ...base, id: id(), no: no(col, l.date), party: t.id, acct: l.acct, amount: l.dep, tds: 0, mode: modeOf(l.desc), alloc: alloc("inv", t.id, l.dep) }; }
    else if (t.kind === "party" && l.wd && t.type !== "Customer") { col = "payments"; d = { ...base, id: id(), no: no(col, l.date), kind: "vendor", party: t.id, acct: l.acct, amount: l.wd, tds: 0, mode: modeOf(l.desc), alloc: alloc("bill", t.id, l.wd) }; }
    else if (t.kind === "ledger" && l.wd) { col = "payments"; d = { ...base, id: id(), no: no(col, l.date), kind: "account", to: t.id, payee: t.name, acct: l.acct, taxable: l.wd, gst: 0, intra: "yes", tds: 0, amount: l.wd, mode: modeOf(l.desc) }; }
    else { // money in from a vendor, money out to a customer, or money in from a ledger (capital, loan, another bank…)
      col = "journals"; const other = t.kind === "party" ? { acct: t.type === "Vendor" ? "creditors" : "debtors", party: t.id } : { acct: t.id, party: "" };
      d = { ...base, id: id(), no: no(col, l.date), lines: l.dep ? [{ acct: l.acct, party: "", dr: amt, cr: 0 }, { ...other, dr: 0, cr: amt }] : [{ ...other, dr: amt, cr: 0 }, { acct: l.acct, party: "", dr: 0, cr: amt }] };
    }
    out[col].push(d); links.push({ ...l, status: "Matched", match: { key: col + ":" + d.id, src: col, id: d.id, vno: d.no, auto: true } });
  }
  return { out, links };
}
function autoPost(afterUpload) {
  if (!banks().some(b => b.id === acct)) acct = (banks()[0] || {}).id;
  const lines = A.S.bankst.filter(x => x.acct === acct && x.status !== "Deleted"), plan = autoPlan(lines, suggestAll(lines, vouchers()));
  if (!plan.items.length) { if (!afterUpload) A.toast("No line names a party or ledger that is in the app"); return; }
  const { out, links } = buildDocs(plan.items), np = plan.items.filter(i => i.t.kind === "party").length;
  A.ask(`Post ${plan.items.length} bank line(s) automatically? ${np} go to the customer / vendor ledger named in the narration (receipts and payments are set against the oldest open invoices and bills) and ${plan.items.length - np} go to expense or other ledgers. This makes ${out.receipts.length} receipt(s), ${out.payments.length} payment(s) and ${out.journals.length} journal(s). ${plan.review.length} line(s) with no name found stay in “To match” for you to check.`, async () => {
    try {
      for (const col of ["receipts", "payments", "journals"]) for (let i = 0; i < out[col].length; i += 2000) { const r = await A.api("bulk", { col, docs: out[col].slice(i, i + 2000) }); r.docs.forEach(d => A.upsert(col, d)); }
      for (let i = 0; i < links.length; i += 2000) { const r = await A.api("bulk", { col: "bankst", docs: links.slice(i, i + 2000) }); r.docs.forEach(d => A.upsert("bankst", d)); }
      A.close(); A.render(); A.toast(`${links.length} lines posted to ledgers`);
    } catch (err) { A.close(); A.render(); A.toast("Stopped: " + (err.message || err)); }
  }, "Yes, post them");
}
