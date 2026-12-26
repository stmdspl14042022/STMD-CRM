// Credit & debit notes. A credit note credits the party's account (sales return, rate difference, discount to a
// customer); a debit note debits it (extra charge to a customer, goods or rate difference back to a vendor).
// Postings are in books-core.js, stock moves (only when goods actually come back / go back) in stock-core.js.
import { noteCalc } from "./gst-core.js";
import { allAccounts } from "./books-core.js";

let A, tab = "CN";
const TYPE = { CN: "Credit note", DN: "Debit note" };
const REASONS = ["Sales return", "Rate difference", "Discount", "Short / damaged supply", "Purchase return", "Other"];
const calc = d => noteCalc(d, A.CTX);
const live = d => d.status !== "Cancelled";

export function init(app) {
  A = app;
  Object.assign(A.R, { notes: viewNotes });
  Object.assign(A.fns, { note: id => noteForm(id ? A.S.notes.find(x => x.id === id) : null), ntab: t => { tab = t; A.render(); }, noteNew: t => noteForm(null, t), notePrint: id => printNote(id) });
}

function nextNo(type, date) {
  const f = A.fy(date), pre = type + "/" + f + "/", re = new RegExp("^" + type + "/" + f + "/(\\d+)$");
  const n = Math.max(0, ...A.S.notes.map(x => (re.exec(x.no || "") || [])[1]).filter(Boolean).map(Number));
  return pre + String(n + 1).padStart(3, "0");
}

function viewNotes() {
  const all = A.S.notes.filter(A.inFY), rows = all.filter(d => (d.type || "CN") === tab)
    .filter(d => A.match(d.no, A.PT(d.party).name, d.invNo, d.reason, d.irn)).sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  const sum = t => all.filter(d => (d.type || "CN") === t && live(d)).reduce((a, d) => a + calc(d).total, 0);
  const cnt = t => all.filter(d => (d.type || "CN") === t).length;
  const tabs = `<div class="dtabs scroll" role="tablist" style="margin-bottom:10px">${["CN", "DN"].map(t => `<button role="tab" aria-selected="${t === tab}" class="${t === tab ? "on" : ""}" data-fn="ntab" data-arg="${t}">${TYPE[t]}s <span class="sub" style="display:inline">${cnt(t)}</span></button>`).join("")}</div>`;
  return A.head("Credit & debit notes", "Credit notes reduce what a customer owes (returns, rate difference, discount). Debit notes add to it, or reduce what we owe a vendor. GST is adjusted in the returns.",
    A.search("Search number, party, invoice…") + (A.canW("notes") ? `<button class="btn pri" data-fn="noteNew" data-arg="${tab}">New ${TYPE[tab].toLowerCase()}</button>` : "")) +
    `<div class="kpis"><div class="kpi"><span>Credit notes</span><b>₹${A.inr(sum("CN"))}</b><small>${cnt("CN")} notes</small></div><div class="kpi"><span>Debit notes</span><b>₹${A.inr(sum("DN"))}</b><small>${cnt("DN")} notes</small></div></div>` + tabs +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Number</th><th>Date</th><th>Party</th><th>Against invoice</th><th>Reason</th><th class="num">Taxable ₹</th><th class="num">GST ₹</th><th class="num">Total ₹</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(d => {
      const c = calc(d), st = d.status === "Cancelled" ? A.chip("Cancelled") : d.irn ? '<span class="chip ok">IRN</span>' : "";
      return `<tr><td><b>${A.esc(d.no)}</b></td><td>${A.dmy(d.date)}</td><td>${A.esc(A.PT(d.party).name || d.partyName || "")}<span class="sub">${d.side === "purchase" ? "Vendor" : "Customer"}</span></td><td>${A.esc(d.invNo || "")}${d.invDate ? `<span class="sub">${A.dmy(d.invDate)}</span>` : ""}</td><td>${A.esc(d.reason || "")}${d.stock === "yes" ? '<span class="sub">Goods moved in stock</span>' : ""}</td><td class="num">${A.inr(c.ass)}</td><td class="num">${A.inr(c.cg + c.sg + c.ig)}</td><td class="num"><b>${A.inr(c.total)}</b></td><td>${st}</td><td class="num"><button class="btn sm" data-fn="note" data-arg="${A.esc(d.id)}">Open</button></td></tr>`;
    }).join("") || A.emptyRow(10, `No ${TYPE[tab].toLowerCase()}s yet.`)}</tbody></table></div>`;
}

function noteForm(d, type) {
  const isNew = !d; d = d ? JSON.parse(JSON.stringify(d)) : { type: type || tab, side: "sales", date: A.today(), gst: 18, lines: [], status: "Active", reason: (type || tab) === "CN" ? "Rate difference" : "Other" };
  if (isNew) d.no = nextNo(d.type, d.date);
  if (!d.lines.length) d.lines = [];
  const edit = A.canW("notes");
  const parties = side => A.S.parties.filter(p => p.type === "Both" || p.type === (side === "purchase" ? "Vendor" : "Customer"));
  const docsOf = (side, pid) => (side === "purchase" ? A.S.bills : A.S.inv).filter(x => x.party === pid).sort((a, b) => b.date.localeCompare(a.date));
  A.open((isNew ? "New " + TYPE[d.type].toLowerCase() : TYPE[d.type] + " " + d.no),
    `<form id="f" class="form">${A.SEL("type", "Type *", d.type, [["CN", "Credit note"], ["DN", "Debit note"]])}${A.SEL("side", "For *", d.side || "sales", [["sales", "Customer (sales)"], ["purchase", "Vendor (purchase)"]])}
    ${A.F("no", "Number *", d.no, "text", 'required maxlength="20"')}${A.F("date", "Date *", d.date, "date", "required")}
    <label>Party *<select name="party" required></select></label><label>Against invoice<select name="inv"></select></label>
    ${A.F("invNo", "Original invoice no.", d.invNo)}${A.F("invDate", "Original invoice date", d.invDate, "date")}
    ${A.SEL("reason", "Reason", d.reason || "Other", REASONS.map(r => [r, r]))}${A.SEL("stock", "Goods moved in stock?", d.stock || "no", [["no", "No (value only)"], ["yes", "Yes, goods returned"]])}
    ${A.F("taxable", "Taxable value ₹ (when no items)", d.taxable ?? "", "number", 'step="0.01" min="0"')}${A.SEL("gst", "GST rate % (when no items)", String(d.gst ?? 18), [["0", "0"], ["5", "5"], ["12", "12"], ["18", "18"], ["28", "28"]])}${A.SEL("acct", "Post amount to (ledger)", d.acct || "", [["", "Sales / Purchases (default)"], ...allAccounts(A.S).filter(a => /Expenses|Income/i.test(a.group || "")).sort((a, b) => a.name.localeCompare(b.name)).map(a => [a.id, a.name])])}
    ${A.F("freight", "Freight ₹", d.freight || "", "number", 'step="0.01" min="0"')}${A.F("notes", "Narration", d.notes, "textarea")}</form>
    <div class="sec">Items (optional, needed for returns)</div><div class="scroll"><table class="lines"><thead><tr><th>Part</th><th class="num">Qty</th><th class="num">Rate ₹</th><th class="num">Amount ₹</th><th></th></tr></thead><tbody id="ln"></tbody></table></div>
    <button class="btn sm" id="addl" type="button">Add item</button><div class="tot" id="tot"></div>
    <details style="margin-top:12px"${d.irn ? " open" : ""}><summary class="sec" style="cursor:pointer">E-invoice (IRN) details</summary><form id="ei" class="form">${A.F("irn", "IRN (64 characters)", d.irn, "text", 'maxlength="64" pattern="[0-9a-fA-F]{64}"')}${A.F("ack", "Ack number", d.ack)}${A.F("ackDt", "Ack date", d.ackDt)}</form></details>
    <div class="err" id="er"></div>`,
    `${!isNew && edit ? `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>` : ""}<button class="btn" data-x>Close</button>${!isNew ? `<button class="btn" data-fn="notePrint" data-arg="${A.esc(d.id)}">Print</button>` : ""}${edit ? `<button class="btn pri" id="sv">Save</button>` : ""}`);
  const f = A.$("#f"), fv = k => f.querySelector(`[name=${k}]`).value;
  const fillParty = () => { const s = fv("side"); f.party.innerHTML = `<option value="">Choose…</option>` + parties(s).map(p => `<option value="${A.esc(p.id)}" ${p.id === d.party ? "selected" : ""}>${A.esc(p.name)}</option>`).join(""); fillInv(); };
  const fillInv = () => { const L = docsOf(fv("side"), f.party.value); f.inv.innerHTML = `<option value="">— not in app / none —</option>` + L.map(x => `<option value="${A.esc(x.id)}" ${x.id === d.inv ? "selected" : ""}>${A.esc(x.billNo || x.no)} · ${A.dmy(x.date)}</option>`).join(""); };
  const draw = () => {
    A.$("#ln").innerHTML = d.lines.map((l, i) => `<tr><td style="min-width:220px"><select data-i="${i}" data-k="p" aria-label="Part"><option value="">Choose part…</option>${A.S.parts.map(p => `<option value="${A.esc(p.id)}" ${p.id === l.p ? "selected" : ""}>${A.esc(p.code)} — ${A.esc(p.desc || "")}</option>`).join("")}</select></td><td><input class="q num" type="number" min="0" step="1" data-i="${i}" data-k="q" value="${A.esc(l.q)}" aria-label="Quantity"></td><td><input class="r num" type="number" min="0" step="0.0001" data-i="${i}" data-k="r" value="${A.esc(l.r)}" aria-label="Rate"></td><td class="num" id="na${i}">${A.inr((+l.q || 0) * (+l.r || 0))}</td><td><button type="button" class="btn sm ghost" data-rl="${i}" aria-label="Remove line">✕</button></td></tr>`).join("") || `<tr><td colspan="5" class="note">No items: the taxable value above is used.</td></tr>`;
    totals();
  };
  const totals = () => { d.lines.forEach((l, i) => { const x = A.$("#na" + i); if (x) x.textContent = A.inr((+l.q || 0) * (+l.r || 0)); }); const c = calc(collect()); A.$("#tot").innerHTML = `<span>Taxable value</span><b>₹${A.inr(c.ass)}</b>${c.intra ? `<span>CGST</span><b>₹${A.inr(c.cg)}</b><span>SGST</span><b>₹${A.inr(c.sg)}</b>` : `<span>IGST</span><b>₹${A.inr(c.ig)}</b>`}<span>Round off</span><b>${A.inr(c.round)}</b><span class="g">Total</span><b class="g">₹${A.inr(c.total)}</b>`; };
  const collect = () => {
    const v = { ...d, ...Object.fromEntries(new FormData(f)), ...Object.fromEntries(new FormData(A.$("#ei"))) };
    v.lines = d.lines.filter(l => l.p).map(l => ({ p: l.p, q: +l.q || 0, r: +l.r || 0 })); v.gst = +v.gst; v.freight = +v.freight || 0; v.taxable = v.lines.length ? 0 : +v.taxable || 0;
    v.irn = (v.irn || "").toLowerCase(); return v;
  };
  f.side.onchange = fillParty; f.party.onchange = () => { fillInv(); totals(); };
  f.inv.onchange = () => { const x = (fv("side") === "purchase" ? A.S.bills : A.S.inv).find(y => y.id === f.inv.value); if (x) { f.invNo.value = x.billNo || x.no; f.invDate.value = x.date; } };
  f.type.onchange = () => { if (isNew) f.no.value = nextNo(fv("type"), fv("date")); };
  f.addEventListener("input", e => { if (["taxable", "gst", "freight"].includes(e.target.name)) totals(); });
  f.gst.onchange = totals;
  A.$("#ln").addEventListener("input", e => { const t = e.target, i = +t.dataset.i, k = t.dataset.k; if (k === undefined) return; d.lines[i][k] = t.value;
    if (k === "p" && !d.lines[i].r) { const p = A.P(t.value), inv = A.S.inv.find(x => x.id === f.inv.value), l0 = inv && inv.lines.find(l => l.p === t.value); d.lines[i].r = l0 ? l0.r : (fv("side") === "purchase" ? p.buy : p.sell) || ""; draw(); } else totals(); });
  A.$("#ln").addEventListener("change", e => { if (e.target.dataset.k) draw(); });
  A.$("#ln").addEventListener("click", e => { const b = e.target.closest("[data-rl]"); if (b) { d.lines.splice(+b.dataset.rl, 1); draw(); } });
  A.$("#addl").onclick = () => { d.lines.push({ p: "", q: "", r: "" }); draw(); };
  fillParty(); draw();
  if (!edit) document.querySelectorAll("#f input,#f select,#f textarea,#ei input").forEach(x => x.disabled = true);
  const sv = A.$("#sv"); if (sv) sv.onclick = async () => {
    const er = A.$("#er"); if (!f.reportValidity() || !A.$("#ei").reportValidity()) return; const v = collect();
    if (!v.lines.length && !v.taxable) { er.textContent = "Add items or a taxable value."; return; }
    if (v.stock === "yes" && !v.lines.length) { er.textContent = "To move goods in stock, add the items."; return; }
    if (A.S.notes.some(x => x.id !== v.id && String(x.no).toUpperCase() === v.no.trim().toUpperCase())) { er.textContent = "Number already used: " + v.no; return; }
    v.no = v.no.trim(); await A.put("notes", v); A.close(); A.toast(TYPE[v.type] + " saved");
  };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => A.ask(`Delete ${TYPE[d.type].toLowerCase()} ${d.no}?`, async () => { await A.del("notes", d.id); A.close(); });
}

function printNote(id) {
  const d = A.S.notes.find(x => x.id === id); if (!d) return; const c = calc(d), b = c.pt, CO = A.CO, e = A.esc, inr = A.inr;
  const rows = c.lines.length ? c.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${e(l.part.code || "")}<br><small>${e(l.part.desc || "")}</small></td><td>${e(l.part.hsn || "")}</td><td class="n">${A.qty(l.q)}</td><td class="n">${inr(l.r)}</td><td class="n">${inr(l.tx)}</td></tr>`).join("")
    : `<tr><td>1</td><td>${e(d.reason || TYPE[d.type])}${d.invNo ? ` against invoice ${e(d.invNo)}${d.invDate ? " dt. " + A.dmy(d.invDate) : ""}` : ""}</td><td></td><td></td><td></td><td class="n">${inr(c.goods)}</td></tr>`;
  A.printHTML(`<!doctype html><html><head><meta charset="utf-8"><title>${e(TYPE[d.type])} ${e(d.no)}</title><style>body{font:13px Arial,sans-serif;margin:24px;color:#000}table{width:100%;border-collapse:collapse}td,th{border:1px solid #444;padding:5px;vertical-align:top}th{background:#eee}.n{text-align:right}h1{font-size:20px;margin:0}.hd{display:flex;gap:16px;align-items:center;margin-bottom:12px}.g{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}</style></head><body>
  <div class="hd"><img src="${A.logo}" style="width:64px"><div><h1>${e(CO.name)}</h1>${e(CO.a1)}, ${e(CO.a2)}, ${e(CO.loc)} ${e(CO.pin)}<br>GSTIN ${e(CO.gstin)} · ${e(CO.stn)}</div></div>
  <h1 style="text-align:center;margin:10px 0">${e(TYPE[d.type].toUpperCase())}</h1>
  <div class="g"><div><b>${d.side === "purchase" ? "Vendor" : "Customer"}</b><br>${e(b.name || "")}<br>${e(b.a1 || "")} ${e(b.a2 || "")}<br>${e(b.city || "")} ${e(b.pin || "")}<br>GSTIN ${e(b.gstin || "Unregistered")}</div>
  <div><b>No.</b> ${e(d.no)}<br><b>Date</b> ${A.dmy(d.date)}${d.invNo ? `<br><b>Original invoice</b> ${e(d.invNo)}${d.invDate ? " dt. " + A.dmy(d.invDate) : ""}` : ""}<br><b>Reason</b> ${e(d.reason || "")}${d.irn ? `<br><b>IRN</b> <small>${e(d.irn)}</small><br><b>Ack</b> ${e(d.ack || "")} ${e(d.ackDt || "")}` : ""}</div></div>
  <table><thead><tr><th>#</th><th>Description</th><th>HSN</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Taxable ₹</th></tr></thead><tbody>${rows}
  ${c.freight ? `<tr><td></td><td>Freight</td><td>996511</td><td></td><td></td><td class="n">${inr(c.freight)}</td></tr>` : ""}
  ${c.intra ? `<tr><td colspan="5" class="n">CGST</td><td class="n">${inr(c.cg)}</td></tr><tr><td colspan="5" class="n">SGST</td><td class="n">${inr(c.sg)}</td></tr>` : `<tr><td colspan="5" class="n">IGST</td><td class="n">${inr(c.ig)}</td></tr>`}
  ${c.round ? `<tr><td colspan="5" class="n">Round off</td><td class="n">${inr(c.round)}</td></tr>` : ""}<tr><th colspan="5" class="n">Total</th><th class="n">₹${inr(c.total)}</th></tr></tbody></table>
  <p>Amount in words: <b>Rupees ${e(A.words(Math.round(c.total)))} only</b></p>${d.notes ? `<p>${e(d.notes)}</p>` : ""}
  <p style="text-align:right;margin-top:48px">For ${e(CO.name)}<br><br><br>Authorised signatory</p></body></html>`);
}
