// Production store, transfers (main ⇄ production), SMT job work (send kits, receive patch boards) and production planning.
let A, planTimer = {};
export function init(app) {
  A = app;
  A.VIEWS.push({ k: "plan", t: "Production planning", g: "Production", need: "plans", o: 1 }, { k: "pstore", t: "Production store", g: "Production", need: "xfer", o: 2 }, { k: "smt", t: "SMT job work", g: "Production", need: "smt", o: 3 });
  Object.assign(A.R, { plan: viewPlan, pstore: viewStore, smt: viewSmt });
  Object.assign(A.fns, {
    xfer: id => xferForm(id ? A.S.xfer.find(x => x.id === id) : null), issue: pid => xferForm(null, { from: "MAIN", to: "PROD", lines: pid ? [{ p: pid, q: "" }] : undefined }), ret: () => xferForm(null, { from: "PROD", to: "MAIN" }),
    smt: id => smtView(A.S.smt.find(o => o.id === id)), smtNew: () => smtForm(), smtFrom: bomId => smtForm({ board: A.S.boms.find(b => b.id === bomId)?.fg }),
    rcvProd: () => A.docForm("grn", { no: A.nextNo("grn", A.today()), date: A.today(), loc: "PROD", lines: [{ p: "", q: "", r: "" }] }),
    challan: id => challan(A.S.smt.find(o => o.id === id)), planMO: () => planMakeOrders(), planIssue: () => planIssue(), planPO: () => planPO(), planSMT: (pid) => { const r = lastPlan.boards.find(b => b.p === pid); smtForm({ board: pid, qty: r ? Math.ceil(r.send) : "" }); }
  });
  document.addEventListener("input", e => { const t = e.target; if (!t.classList?.contains("pex")) return; const id = t.dataset.id; clearTimeout(planTimer[id]); planTimer[id] = setTimeout(async () => { await A.put("plans", { id, extra: +t.value || 0 }); }, 700); });
  const old = A.badges; A.badges = () => ({ ...(old ? old() : {}), smt: A.canR("smt") ? A.S.smt.filter(o => o.status === "Sent" || o.status === "Partly received").length : 0 });
}
const LOC = { MAIN: "Main store", PROD: "Production store" };
const bomOf = pid => A.S.boms.find(b => b.fg === pid && b.active !== false);
const live = d => d.status !== "Cancelled";

/* ================= production store & transfers ================= */
function viewStore() {
  const B = A.balances(A.S), rows = A.S.parts.filter(p => { const b = B[p.id] || {}; return (b.PROD || b.SMT || p.kind === "Patch board" || A.S.boms.some(x => (x.lines || []).some(l => l.p === p.id))) && A.match(p.code, p.desc, p.cat, p.kind); })
    .sort((a, b) => ((B[b.id] || {}).PROD || 0) * (+b.buy || 0) - ((B[a.id] || {}).PROD || 0) * (+a.buy || 0));
  const val = rows.reduce((a, p) => a + Math.max(0, (B[p.id] || {}).PROD || 0) * (+p.buy || 0), 0), atSmt = rows.reduce((a, p) => a + Math.max(0, (B[p.id] || {}).SMT || 0) * (+p.buy || 0), 0);
  const xf = A.S.xfer.filter(A.inFY).sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no)).slice(0, 30);
  return A.head("Production store", "Production components and PCBs are received straight in here, and patch boards come back here from SMT. Kept separate from the main store you sell from.", A.search("Search part…") + `<button class="btn" data-new="xfer" data-fn="issue">Issue from main store</button><button class="btn" data-new="xfer" data-fn="ret">Return to main store</button><button class="btn pri" data-new="grn" data-fn="rcvProd">Receive into production store</button>`) +
    `<div class="kpis"><div class="kpi"><span>Production store value</span><b>₹${A.inr(val)}</b><small>${rows.filter(p => (B[p.id] || {}).PROD > 0).length} items in stock</small></div><div class="kpi"><span>Material at SMT vendors</span><b>₹${A.inr(atSmt)}</b><small>${A.S.smt.filter(o => !o.closed && live(o)).length} open job-work orders</small></div><div class="kpi"><span>Patch boards ready</span><b>${A.qty(A.S.parts.filter(p => p.kind === "Patch board").reduce((a, p) => a + Math.max(0, (B[p.id] || {}).PROD || 0), 0))}</b><small>in the production store</small></div></div>
    <div class="sheet scroll"><table class="stack"><thead><tr><th>Item</th><th>Type</th><th class="num">Production store</th><th class="num">At SMT</th><th class="num">Main store</th><th class="num">Value ₹</th><th></th></tr></thead><tbody>${rows.map(p => { const b = B[p.id] || {}; return `<tr><td><b>${A.esc(p.code)}</b><span class="sub">${A.esc(p.desc || "")}</span></td><td>${p.kind === "Patch board" ? A.chip("Patch board") : p.kind === "Finished" ? A.chip("Finished") : "Component"}</td><td class="num">${(b.PROD || 0) < 0 ? `<span class="chip bad">${A.qty(b.PROD)}</span>` : `<b>${A.qty(b.PROD || 0)}</b>`}</td><td class="num">${b.SMT ? A.qty(b.SMT) : "–"}</td><td class="num">${A.qty(b.MAIN || 0)}</td><td class="num">${A.inr(Math.max(0, b.PROD || 0) * (+p.buy || 0))}</td><td class="num"></td></tr>`; }).join("") || A.emptyRow(7, "Nothing in the production store yet. Receive production components here, or raise a purchase order with “Deliver to: Production store”.")}</tbody></table></div>
    <h2 style="font-size:18px;margin:22px 0 10px">Recent transfers</h2><div class="sheet scroll"><table class="stack"><thead><tr><th>No.</th><th>Date</th><th>From → to</th><th>Items</th><th></th></tr></thead><tbody>${xf.map(x => `<tr><td><b>${A.esc(x.no)}</b></td><td>${A.dmy(x.date)}</td><td>${LOC[x.from]} → ${LOC[x.to]}${x.status === "Cancelled" ? " " + A.chip("Cancelled") : ""}</td><td>${(x.lines || []).map(l => `${A.esc(A.P(l.p).code)} × ${A.qty(l.q)}`).join("<br>")}</td><td class="num"><button class="btn sm" data-fn="xfer" data-arg="${A.esc(x.id)}">Open</button></td></tr>`).join("") || A.emptyRow(5, "No transfers yet.")}</tbody></table></div>`;
}
function xferForm(x, preset) {
  const isNew = !x; x = x ? JSON.parse(JSON.stringify(x)) : { date: A.today(), from: "MAIN", to: "PROD", lines: [{ p: "", q: "" }], ...(preset || {}) };
  if (!x.lines || !x.lines.length) x.lines = [{ p: "", q: "" }]; if (isNew) x.no = A.nextNo("xfer", x.date);
  const ro = !A.canW("xfer");
  A.open(isNew ? (x.from === "MAIN" ? "Issue to production store" : "Return to main store") : "Transfer " + x.no, `<form id="f" class="form">${A.F("no", "Transfer no. *", x.no, "text", "required")}${A.F("date", "Date *", x.date, "date", "required")}
    ${A.SEL("from", "From", x.from, [["MAIN", "Main store"], ["PROD", "Production store"]])}${A.SEL("to", "To", x.to, [["PROD", "Production store"], ["MAIN", "Main store"]])}${x.status ? A.SEL("status", "Status", x.status, [["Done", "Done"], ["Cancelled", "Cancelled"]]) : ""}${A.F("notes", "Notes / issued to", x.notes)}</form>
    <div class="scroll"><table class="lines"><thead><tr><th>Item</th><th class="num">Available at source</th><th class="num">Qty</th><th></th></tr></thead><tbody id="ln"></tbody></table></div><button class="btn sm" id="addl" type="button">Add item</button><div class="err" id="er"></div>`,
    `<button class="btn" data-x>Close</button>${ro ? "" : `<button class="btn pri" id="sv">Save transfer</button>`}`);
  const f = A.$("#f"), ln = A.$("#ln"), avail = pid => A.stockOf(pid, f.from.value) + (isNew || x.from !== f.from.value ? 0 : (x.lines.find(l => l.p === pid && l.saved) ? 0 : 0));
  const draw = () => { ln.innerHTML = x.lines.map((l, i) => `<tr><td style="min-width:240px"><select data-i="${i}" data-k="p" aria-label="Item"><option value="">Choose…</option>${A.S.parts.filter(p => p.kind !== "Finished" || f.from.value === "PROD").map(p => `<option value="${A.esc(p.id)}" ${p.id === l.p ? "selected" : ""}>${A.esc(p.code)}${p.desc ? " — " + A.esc(p.desc) : ""}</option>`).join("")}</select></td><td class="num">${l.p ? A.qty(avail(l.p)) : ""}</td><td><input class="q num" type="number" min="0" step="1" data-i="${i}" data-k="q" value="${A.esc(l.q)}" aria-label="Quantity"></td><td><button type="button" class="btn sm ghost" data-rl="${i}" aria-label="Remove">✕</button></td></tr>`).join(""); };
  ln.addEventListener("input", e => { const t = e.target, i = +t.dataset.i, k = t.dataset.k; if (k === undefined) return; x.lines[i][k] = t.value; if (k === "p") draw(); });
  ln.addEventListener("click", e => { const b = e.target.closest("[data-rl]"); if (b) { x.lines.splice(+b.dataset.rl, 1); if (!x.lines.length) x.lines.push({ p: "", q: "" }); draw(); } });
  A.$("#addl").onclick = () => { x.lines.push({ p: "", q: "" }); draw(); };
  f.from.onchange = () => { f.to.value = f.from.value === "MAIN" ? "PROD" : "MAIN"; draw(); }; f.to.onchange = () => { f.from.value = f.to.value === "MAIN" ? "PROD" : "MAIN"; draw(); };
  draw();
  if (ro) { A.$("#dB").querySelectorAll("input,select,button").forEach(e => e.disabled = true); return; }
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; const v = { ...x, ...A.form() }; v.lines = x.lines.filter(l => l.p && +l.q > 0).map(l => ({ p: l.p, q: +l.q }));
    if (!v.lines.length) { A.$("#er").textContent = "Add at least one item."; return; }
    const short = isNew ? v.lines.filter(l => l.q > A.stockOf(l.p, v.from)).map(l => A.P(l.p).code) : [];
    if (short.length && !A.$("#er").dataset.ok) { A.$("#er").textContent = `More than available in the ${LOC[v.from].toLowerCase()}: ${short.join(", ")}. Save again to transfer anyway.`; A.$("#er").dataset.ok = 1; return; }
    if (!v.status) v.status = "Done"; await A.put("xfer", v); A.close(); A.toast("Transfer saved"); };
}

/* ================= SMT job work ================= */
function viewSmt() {
  const rows = A.S.smt.filter(A.inFY).filter(o => A.match(o.no, A.PT(o.vendor).name, A.P(o.board).code, o.status)).sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  const open = rows.filter(o => !o.closed && live(o)), pend = open.reduce((a, o) => a + A.smtStatus(o).pending, 0);
  return A.head("SMT job work", "Send component kits and PCBs to the SMT vendor on a job-work challan, then receive the patch boards back into the production store.", A.search("Search order, vendor, board…") + `<button class="btn pri" data-new="smt" data-fn="smtNew">New SMT order</button>`) +
    `<div class="kpis"><div class="kpi"><span>Open job-work orders</span><b>${open.length}</b><small>${A.qty(pend)} patch boards still to come</small></div><div class="kpi"><span>Late</span><b>${open.filter(o => o.due && o.due < A.today()).length}</b><small>past expected return date</small></div></div>
    <div class="sheet scroll"><table class="stack"><thead><tr><th>Order</th><th>SMT vendor</th><th>Patch board</th><th class="num">Ordered</th><th class="num">Received</th><th class="num">Pending</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(o => { const st = A.smtStatus(o), late = !o.closed && o.due && o.due < A.today() && st.pending > 0;
      return `<tr><td><b>${A.esc(o.no)}</b><span class="sub">${A.dmy(o.date)}${o.due ? " · due " + A.dmy(o.due) : ""}</span></td><td>${A.esc(A.PT(o.vendor).name)}</td><td>${A.esc(A.P(o.board).code)}</td><td class="num">${A.qty(o.qty)}</td><td class="num">${A.qty(st.rec)}</td><td class="num">${st.pending ? `<b>${A.qty(st.pending)}</b>` : "–"}</td><td>${late ? A.chip("Late") : A.chip(o.status)}</td><td class="num"><button class="btn sm" data-fn="smt" data-arg="${A.esc(o.id)}">Open</button></td></tr>`; }).join("") || A.emptyRow(8, "No SMT orders yet.")}</tbody></table></div>`;
}
function smtForm(preset) {
  const boards = A.S.parts.filter(p => p.kind === "Patch board" && bomOf(p.id)), o = { date: A.today(), from: "PROD", qty: "", ...(preset || {}) }; o.no = A.nextNo("smt", o.date);
  A.open("New SMT job-work order", `<form id="f" class="form">${A.F("no", "Job-work challan no. *", o.no, "text", "required")}${A.F("date", "Send date *", o.date, "date", "required")}
    ${A.SEL("vendor", "SMT vendor *", o.vendor || "", [["", "Choose vendor…"], ...A.S.parties.filter(p => p.type !== "Customer").map(p => [p.id, p.name])])}${A.SEL("board", "Patch board *", o.board || "", [["", "Choose patch board…"], ...boards.map(p => [p.id, p.code + (p.desc ? " — " + p.desc : "")])])}
    ${A.F("qty", "Boards to make *", o.qty, "number", 'min="1" step="1" required')}${A.F("rate", "SMT charge per board ₹", o.rate ?? "", "number", 'step="0.01" min="0"')}${A.F("due", "Expected back by", o.due, "date")}${A.F("vehicle", "Vehicle / sent through", o.vehicle)}</form>
    ${boards.length ? "" : '<p class="err">No patch board has an SMT BOM yet. Add the patch board in Parts Master (Type = Patch board) and its BOM first.</p>'}
    <div class="sec">Kit to send (from the production store)</div><div class="scroll"><table class="lines"><thead><tr><th>Component / PCB</th><th class="num">Per board</th><th class="num">Needed</th><th class="num">In production store</th><th class="num">Send (incl. spares)</th></tr></thead><tbody id="ln"></tbody></table></div><div class="err" id="er"></div>`,
    `<button class="btn" data-x>Cancel</button><button class="btn pri" id="sv">Save & send</button>`);
  const f = A.$("#f"), ln = A.$("#ln"); let lines = [];
  const draw = () => { const b = bomOf(f.board.value), q = +f.qty.value || 0; if (b && (+f.rate.value === 0 && f.rate.value === "")) f.rate.value = b.conv || "";
    lines = (b?.lines || []).map((l, i) => ({ p: l.p, per: +l.q, need: +l.q * q, sent: lines[i]?.p === l.p && lines[i].touched ? lines[i].sent : Math.ceil(+l.q * q), touched: lines[i]?.p === l.p && lines[i].touched }));
    ln.innerHTML = lines.map((l, i) => { const st = A.stockOf(l.p, "PROD"); return `<tr><td>${A.esc(A.P(l.p).code)}<span class="sub">${A.esc(A.P(l.p).desc || "")}</span></td><td class="num">${l.per}</td><td class="num">${A.qty(l.need)}</td><td class="num">${st < l.sent ? `<span class="chip bad">${A.qty(st)}</span>` : A.qty(st)}</td><td><input class="q num" type="number" min="0" step="1" data-i="${i}" value="${l.sent}" aria-label="Quantity to send"></td></tr>`; }).join("") || '<tr><td colspan="5" class="note">Choose a patch board and quantity.</td></tr>'; };
  ln.addEventListener("input", e => { const i = +e.target.dataset.i; lines[i].sent = +e.target.value || 0; lines[i].touched = true; });
  f.board.onchange = () => { lines = []; f.rate.value = ""; draw(); }; f.qty.oninput = draw; draw();
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; if (!lines.length) { A.$("#er").textContent = "Choose a patch board that has a BOM."; return; }
    const short = lines.filter(l => l.sent > A.stockOf(l.p, "PROD")).map(l => A.P(l.p).code);
    if (short.length && !A.$("#er").dataset.ok) { A.$("#er").textContent = `Not enough in the production store: ${short.join(", ")}. Issue them from the main store first, or save again to send anyway.`; A.$("#er").dataset.ok = 1; return; }
    const v = A.form(); const doc = { ...v, qty: +v.qty, rate: +v.rate || 0, from: "PROD", status: "Sent", lines: lines.map(l => ({ p: l.p, per: l.per, sent: +l.sent })), receipts: [] };
    const s = await A.put("smt", doc); A.close(); A.toast("SMT order saved — print the challan to send with the kit"); smtView(s); };
}
function smtView(o) {
  if (!o) return; const st = A.smtStatus(o), can = A.canW("smt") && !o.closed && live(o);
  A.open(`SMT order ${o.no} · ${A.PT(o.vendor).name}`, `<div class="kpis"><div class="kpi"><span>Patch board</span><b style="font-size:18px">${A.esc(A.P(o.board).code)}</b><small>${A.esc(A.P(o.board).desc || "")}</small></div><div class="kpi"><span>Ordered / received</span><b>${A.qty(st.rec)} / ${A.qty(o.qty)}</b><small>${st.pending ? A.qty(st.pending) + " pending" : "complete"}</small></div><div class="kpi"><span>Status</span><b style="font-size:18px">${A.esc(o.status)}</b><small>sent ${A.dmy(o.date)}${o.due ? " · due " + A.dmy(o.due) : ""}</small></div></div>
    <div class="sec">Kit with the vendor</div><div class="scroll"><table class="lines"><thead><tr><th>Component</th><th class="num">Sent</th><th class="num">Used (per board × received)</th><th class="num">Balance with vendor</th></tr></thead><tbody>${st.lines.map(l => `<tr><td>${A.esc(A.P(l.p).code)}</td><td class="num">${A.qty(l.sent)}</td><td class="num">${A.qty(l.used)}</td><td class="num">${l.left < 0 ? `<span class="chip bad">${A.qty(l.left)}</span>` : A.qty(l.left)}</td></tr>`).join("")}</tbody></table></div>
    <div class="sec">Patch boards received</div><div class="scroll"><table class="lines"><thead><tr><th>Date</th><th>Vendor challan / invoice</th><th class="num">Boards</th></tr></thead><tbody>${(o.receipts || []).map(r => `<tr><td>${A.dmy(r.date)}</td><td>${A.esc(r.ref || "")}</td><td class="num">${A.qty(r.qty)}</td></tr>`).join("") || '<tr><td colspan="3" class="note">Nothing received yet.</td></tr>'}</tbody></table></div>
    ${o.closed ? `<p class="note">Closed on ${A.dmy(o.closedOn)} — leftover kit ${o.closeMode === "return" ? "returned to the production store" : "written off as SMT wastage"}.</p>` : ""}<p class="note">Enter the SMT vendor’s invoice under Purchase bills, using “SMT / job work charges”.</p>`,
    `<button class="btn" data-x>Close</button><button class="btn" id="ch">Print challan</button>${can ? `<button class="btn" id="cl">Close order</button><button class="btn pri" id="rv">Receive patch boards</button>` : ""}`);
  A.$("#ch").onclick = () => challan(o);
  const rv = A.$("#rv"); if (rv) rv.onclick = () => {
    A.open("Receive patch boards · " + o.no, `<form id="f" class="form">${A.F("date", "Received on *", A.today(), "date", "required")}${A.F("qty", "Boards received *", st.pending || "", "number", 'min="1" step="1" required')}${A.F("ref", "Vendor challan / invoice no.", "")}${A.SEL("upd", "Update patch board cost", "yes", [["yes", "Yes — kit cost + SMT charge"], ["no", "No"]])}</form><p class="note">Boards go into the production store. The kit used is worked out from the BOM.</p>`, `<button class="btn" data-x>Cancel</button><button class="btn pri" id="sv">Receive</button>`);
    A.$("#sv").onclick = async () => { if (!A.$("#f").reportValidity()) return; const v = A.form(), receipts = [...(o.receipts || []), { date: v.date, qty: +v.qty, ref: v.ref }], rec = receipts.reduce((a, r) => a + r.qty, 0);
      const s = await A.put("smt", { ...o, receipts, status: rec >= o.qty ? "Received" : "Partly received" });
      if (v.upd === "yes" && A.canW("parts")) { const cost = A.n2((o.lines || []).reduce((a, l) => a + l.per * (+A.P(l.p).buy || 0), 0) + (+o.rate || 0)); await A.put("parts", { ...A.P(o.board), buy: cost }); }
      A.close(); A.toast(`${A.qty(v.qty)} patch boards added to the production store`); smtView(s); }; };
  const cl = A.$("#cl"); if (cl) cl.onclick = () => {
    A.open("Close SMT order " + o.no, `<form id="f" class="form">${A.F("closedOn", "Date *", A.today(), "date", "required")}${A.SEL("closeMode", "Leftover kit", "return", [["return", "Returned to our production store"], ["scrap", "Wastage at vendor — write off"]])}</form><p class="note">${st.pending ? `${A.qty(st.pending)} boards were never received; the order closes short.` : "All boards received."}</p>`, `<button class="btn" data-x>Cancel</button><button class="btn pri" id="sv">Close order</button>`);
    A.$("#sv").onclick = async () => { if (!A.$("#f").reportValidity()) return; const v = A.form(); await A.put("smt", { ...o, ...v, closed: true, status: "Closed" }); A.close(); A.toast("Order closed"); }; };
}
function challan(o) {
  const v = A.PT(o.vendor), st = A.S.settings, rows = (o.lines || []).map((l, i) => { const p = A.P(l.p); return `<tr><td>${i + 1}</td><td><b>${A.esc(p.code)}</b> ${A.esc(p.desc || "")}</td><td>${A.esc(p.hsn || "")}</td><td class="r">${A.qty(l.sent)}</td><td>${A.esc(p.uom || "NOS")}</td><td class="r">${A.inr(p.buy)}</td><td class="r">${A.inr(l.sent * (+p.buy || 0))}</td></tr>`; }).join("");
  const total = (o.lines || []).reduce((a, l) => a + l.sent * (+A.P(l.p).buy || 0), 0);
  A.printHTML(`<!DOCTYPE html><html><meta charset="utf-8"><title>Challan ${A.esc(o.no)}</title><style>body{font:12px Arial;margin:24px;color:#111}table{width:100%;border-collapse:collapse}td,th{border:1px solid #444;padding:5px 6px;text-align:left;vertical-align:top}th{background:#eef1f8}.r{text-align:right}.n{border:0}h1{font-size:18px;margin:0;color:#0b2f7a}.t{text-align:center;font-weight:bold;font-size:15px;margin:10px 0}</style><body>
    <table><tr><td class="n" style="width:90px"><img src="${A.logo}" width="80" alt=""></td><td class="n"><h1>${A.esc(A.CO.name)}</h1>${A.esc(A.CO.a1)}, ${A.esc(A.CO.a2)}<br>${A.CO.loc}, ${A.CO.dist}, ${A.CO.stn} – ${A.CO.pin}<br>GSTIN: <b>${A.CO.gstin}</b>${st.phone ? " · Ph " + A.esc(st.phone) : ""}</td></tr></table>
    <div class="t">DELIVERY CHALLAN — GOODS SENT FOR JOB WORK (SMT ASSEMBLY)</div>
    <table><tr><td style="width:55%"><b>To (job worker)</b><br><b>${A.esc(v.name || "")}</b><br>${A.esc(v.a1 || "")}${v.a2 ? ", " + A.esc(v.a2) : ""}<br>${A.esc(v.city || "")} – ${A.esc(v.pin || "")}<br>GSTIN: ${A.esc(v.gstin || "Unregistered")}<br>State: ${A.esc(A.STATES[v.st] || "")} (${A.esc(v.st || "")})</td><td>Challan no: <b>${A.esc(o.no)}</b><br>Date: ${A.dmy(o.date)}<br>Purpose: Job work — SMT assembly<br>To return as: <b>${A.esc(A.P(o.board).code)}</b> × ${A.qty(o.qty)} patch boards${o.due ? "<br>Expected by: " + A.dmy(o.due) : ""}${o.vehicle ? "<br>Sent through: " + A.esc(o.vehicle) : ""}</td></tr></table><br>
    <table><tr><th>#</th><th>Description</th><th>HSN</th><th class="r">Qty</th><th>Unit</th><th class="r">Rate</th><th class="r">Value ₹</th></tr>${rows}<tr><th colspan="6" class="r">Total value (not a sale)</th><th class="r">${A.inr(total)}</th></tr></table>
    <p>Goods sent for job work under section 143 of the CGST Act read with rule 55 of the CGST Rules. No sale is involved; goods to be returned after processing. Report in ITC-04.</p><br>
    <table><tr><td class="n" style="width:50%">Received the above goods in good condition<br><br><br>Job worker’s signature & stamp</td><td class="n" style="text-align:right">For ${A.esc(A.CO.name)}<br><br><br>Authorised signatory</td></tr></table></body></html>`);
}

/* ================= production planning ================= */
let lastPlan = { fgs: [], boards: [], comps: [] };
function computePlan() {
  const S = A.S, B = A.balances(S), z = { MAIN: 0, PROD: 0, SMT: 0 }, extra = Object.fromEntries((S.plans || []).map(p => [p.id, +p.extra || 0]));
  const soPend = {}; S.so.filter(s => !["Cancelled", "Dispatched"].includes(A.soStatus(s))).forEach(s => s.lines.forEach(l => { soPend[l.p] = (soPend[l.p] || 0) + Math.max(0, l.q - A.shipped(s, l.p)); }));
  const mo = {}; S.prod.filter(m => m.status === "Planned").forEach(m => { mo[m.fg] = (mo[m.fg] || 0) + (+m.qty || 0); });
  const fgs = S.parts.filter(p => p.kind === "Finished").map(p => { const main = (B[p.id] || z).MAIN, so = soPend[p.id] || 0, ex = extra[p.id] || 0, pl = mo[p.id] || 0, make = Math.max(0, so + ex - main - pl);
    return { p: p.id, so, ex, main, pl, make, build: make + pl, bom: bomOf(p.id) }; });
  const need = {}, addNeed = (pid, q, via) => { if (q > 0) { const n = need[pid] ||= { q: 0, via: new Set() }; n.q += q; n.via.add(via); } };
  fgs.forEach(f => (f.bom?.lines || []).forEach(l => addNeed(l.p, +l.q * f.build, A.P(f.p).code)));
  const smtPend = {}; S.smt.filter(o => !o.closed && live(o)).forEach(o => { smtPend[o.board] = (smtPend[o.board] || 0) + A.smtStatus(o).pending; });
  const boards = Object.keys(need).filter(pid => A.P(pid).kind === "Patch board").map(pid => { const n = need[pid].q, prod = (B[pid] || z).PROD, pend = smtPend[pid] || 0, send = Math.max(0, n - prod - pend); return { p: pid, need: n, prod, pend, send, bom: bomOf(pid), via: [...need[pid].via] }; });
  boards.forEach(b => (b.bom?.lines || []).forEach(l => addNeed(l.p, +l.q * b.send, A.P(b.p).code + " (SMT)")));
  const comps = Object.keys(need).filter(pid => A.P(pid).kind !== "Patch board" && A.P(pid).kind !== "Finished").map(pid => {
    const n = need[pid].q, prod = (B[pid] || z).PROD, freeMain = Math.max(0, (B[pid] || z).MAIN - A.reserved(pid)), oo = A.onOrder(pid, "PROD"), buy = Math.max(0, n - prod - oo), xfer = 0;
    return { p: pid, need: n, prod, freeMain, oo, xfer, buy, via: [...need[pid].via] }; }).sort((a, b) => b.buy - a.buy || b.xfer - a.xfer);
  return lastPlan = { fgs, boards, comps };
}
function viewPlan() {
  const P = computePlan(), canW = A.canW("plans"), up = v => Math.ceil(v - 1e-9);
  const noBom = P.fgs.filter(f => !f.bom).map(f => A.P(f.p).code);
  return A.head("Production planning", "From open customer orders plus your extra targets: what to assemble, which patch boards to send for SMT, and which components to buy into the production store.", `${A.canW("prod") ? `<button class="btn" data-fn="planMO">Create production orders</button>` : ""}${A.canW("po") ? `<button class="btn pri" data-fn="planPO">Purchase order for shortfall</button>` : ""}`) +
    (noBom.length ? `<p class="note"><span class="chip warn">No BOM</span> ${A.esc(noBom.join(", "))} — add a BOM so they can be planned.</p>` : "") +
    `<div class="sheet scroll"><h2 style="padding:14px 14px 4px">1 · Finished goods</h2><table class="stack"><thead><tr><th>Product</th><th class="num">Open customer orders</th><th class="num">Extra target</th><th class="num">In main store</th><th class="num">Already planned</th><th class="num">New to make</th><th class="num">Total to build</th></tr></thead><tbody>${P.fgs.map(f => `<tr><td><b>${A.esc(A.P(f.p).code)}</b><span class="sub">${A.esc(A.P(f.p).cat || "")}</span></td><td class="num">${A.qty(f.so)}</td><td><input class="r num pex" type="number" min="0" step="1" data-id="${A.esc(f.p)}" value="${f.ex || ""}" ${canW ? "" : "disabled"} aria-label="Extra target for ${A.esc(A.P(f.p).code)}"></td><td class="num">${A.qty(f.main)}</td><td class="num">${A.qty(f.pl)}</td><td class="num">${f.make ? `<b>${A.qty(f.make)}</b>` : "–"}</td><td class="num">${A.qty(f.build)}</td></tr>`).join("") || A.emptyRow(7, "Add finished goods (decoders, drivers, modules, chargers) in Parts Master.")}</tbody></table></div><br>
    <div class="sheet scroll"><h2 style="padding:14px 14px 4px">2 · Patch boards (SMT)</h2><table class="stack"><thead><tr><th>Patch board</th><th>For</th><th class="num">Needed</th><th class="num">In production store</th><th class="num">Pending at SMT</th><th class="num">Send for SMT</th><th></th></tr></thead><tbody>${P.boards.map(b => `<tr><td><b>${A.esc(A.P(b.p).code)}</b></td><td>${A.esc(b.via.join(", "))}</td><td class="num">${A.qty(up(b.need))}</td><td class="num">${A.qty(b.prod)}</td><td class="num">${A.qty(b.pend)}</td><td class="num">${b.send ? `<b>${A.qty(up(b.send))}</b>` : "–"}</td><td class="num">${b.send && A.canW("smt") ? `<button class="btn sm pri" data-fn="planSMT" data-arg="${A.esc(b.p)}">Send for SMT</button>` : ""}</td></tr>`).join("") || A.emptyRow(7, "No patch boards needed for this plan.")}</tbody></table></div><br>
    <div class="sheet scroll"><h2 style="padding:14px 14px 4px">3 · Components & PCBs</h2><table class="stack"><thead><tr><th>Item</th><th>For</th><th class="num">Needed</th><th class="num">Production store</th><th class="num">On order (production)</th><th class="num">To buy</th><th class="num">Main store (trading)</th></tr></thead><tbody>${P.comps.map(c => `<tr><td><b>${A.esc(A.P(c.p).code)}</b></td><td>${A.esc(c.via.slice(0, 3).join(", "))}${c.via.length > 3 ? "…" : ""}</td><td class="num">${A.qty(up(c.need))}</td><td class="num">${A.qty(c.prod)}</td><td class="num">${A.qty(c.oo)}</td><td class="num">${c.buy ? `<span class="chip bad">${A.qty(up(c.buy))}</span>` : "–"}</td><td class="num"><span class="sub" style="display:inline">${A.qty(c.freeMain)}</span></td></tr>`).join("") || A.emptyRow(8, "Nothing needed.")}</tbody></table></div>
    <p class="note">Extra targets save automatically. Main store stock is trading stock and isn’t counted for production; if you ever need it, use Production store → Issue from main store.</p>`;
}
async function planMakeOrders() {
  const P = computePlan(), list = P.fgs.filter(f => f.make > 0 && f.bom); if (!list.length) { A.toast("Nothing new to make"); return; }
  A.ask(`Create ${list.length} production order(s): ${list.map(f => A.P(f.p).code + " × " + A.qty(f.make)).join(", ")}?`, async () => {
    for (const f of list) await A.put("prod", { no: A.nextNo("prod", A.today()), date: A.today(), fg: f.p, bom: f.bom.id, qty: Math.ceil(f.make), status: "Planned", notes: "From production planning" });
    A.close(); A.toast("Production orders created"); }, "Create");
}
function planIssue() { const P = computePlan(), lines = P.comps.filter(c => c.xfer > 0).map(c => ({ p: c.p, q: Math.ceil(c.xfer) })); if (!lines.length) { A.toast("Nothing to issue — the production store has enough"); return; } xferForm(null, { from: "MAIN", to: "PROD", lines, notes: "Shortfall from production planning" }); }
function planPO() {
  const P = computePlan(), lines = P.comps.filter(c => c.buy > 0).map(c => ({ p: c.p, q: Math.ceil(c.buy), r: +A.P(c.p).buy || 0 })); if (!lines.length) { A.toast("Nothing to buy"); return; }
  A.docForm("po", { no: A.nextNo("po", A.today()), date: A.today(), loc: "PROD", lines, notes: "For production (from planning)" });
}
