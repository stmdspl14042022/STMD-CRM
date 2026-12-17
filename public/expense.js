// Expense module: staff claims with receipts → approval → reimbursement; spend report.
import { allAccounts, claimCalc, postings } from "./books-core.js";
import { paymentForm } from "./books.js";

let A, tab = "Submitted";
export function init(app) {
  A = app;
  A.VIEWS.push({ k: "claims", t: "Expense claims", g: "Expense", need: "expenses" }, { k: "spend", t: "Spend report", g: "Expense", need: "payments", roles: ["admin", "accounts"] });
  Object.assign(A.R, { claims: viewClaims, spend: viewSpend });
  Object.assign(A.fns, { claim: id => claimForm(id ? A.S.expenses.find(x => x.id === id) : null), ctab: t => { tab = t; A.render(); }, file: id => openFile(id), reimb: by => reimburse(by) });
  const old = A.badges; A.badges = () => ({ ...(old ? old() : {}), claims: A.me().approve ? A.S.expenses.filter(e => e.status === "Submitted").length : 0 });
}
const cats = () => allAccounts(A.S).filter(a => ["Indirect Expenses", "Direct Expenses"].includes(a.group));
const catName = id => (cats().find(a => a.id === id) || {}).name || id;
const chipS = s => `<span class="chip ${{ Submitted: "v", Approved: "warn", Reimbursed: "ok", Rejected: "bad" }[s] || ""}">${A.esc(s)}</span>`;

function viewClaims() {
  const me = A.me(), appr = me.approve, list = A.S.expenses.filter(A.inFY).filter(e => (appr ? e.status === tab : true) && A.match(e.no, e.byName, e.desc, e.vendor, catName(e.cat))).sort((a, b) => (b.date + b.no).localeCompare(a.date + a.no));
  const counts = s => A.S.expenses.filter(e => e.status === s).length;
  const owed = {}; A.S.expenses.filter(e => e.status === "Approved").forEach(e => { const o = owed[e.by] ||= { name: e.byName || e.by, amt: 0, n: 0 }; o.amt += +e.amount; o.n++; });
  return A.head(appr ? "Expense claims" : "My expense claims", appr ? "Approve staff claims, then reimburse them from bank or cash. Approved claims post to the books." : "Add a claim with a photo of the bill. Accounts will approve and reimburse it.",
    (appr ? ["Submitted", "Approved", "Reimbursed", "Rejected"].map(s => `<button class="btn ${tab === s ? "pri" : ""}" data-fn="ctab" data-arg="${s}">${s} ${counts(s) ? `<em class="cnt">${counts(s)}</em>` : ""}</button>`).join("") : "") + A.search("Search…") + `<button class="btn pri" data-fn="claim">New claim</button>`) +
    (appr && tab === "Approved" && Object.keys(owed).length ? `<div class="kpis">${Object.entries(owed).map(([by, o]) => `<div class="kpi"><span>To reimburse · ${A.esc(o.name)}</span><b>₹${A.inr(o.amt)}</b><small>${o.n} claim(s) · <button class="lnk2" data-fn="reimb" data-arg="${A.esc(by)}">Pay now</button></small></div>`).join("")}</div>` : "") +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Claim</th><th>Date</th>${appr ? "<th>Employee</th>" : ""}<th>Category</th><th>Details</th><th class="num">Amount ₹</th><th>Status</th><th></th></tr></thead><tbody>${list.map(e => `<tr><td><b>${A.esc(e.no)}</b></td><td>${A.dmy(e.date)}</td>${appr ? `<td>${A.esc(e.byName || e.by)}</td>` : ""}<td>${A.esc(catName(e.cat))}</td><td>${A.esc(e.desc || "")}${e.vendor ? `<span class="sub">${A.esc(e.vendor)}</span>` : ""}${(e.files || []).length ? `<span class="sub">${(e.files || []).length} receipt(s) attached</span>` : '<span class="sub" style="color:var(--warn)">No receipt</span>'}</td><td class="num">${A.inr(e.amount)}</td><td>${chipS(e.status)}${e.reason ? `<span class="sub">${A.esc(e.reason)}</span>` : ""}</td><td class="num"><button class="btn sm" data-fn="claim" data-arg="${A.esc(e.id)}">Open</button></td></tr>`).join("") || A.emptyRow(8, appr ? "No claims here." : "No claims yet. Add your first one.")}</tbody></table></div>`;
}

function claimForm(e) {
  const me = A.me(), isNew = !e; e = e ? JSON.parse(JSON.stringify(e)) : { date: A.today(), status: "Submitted", files: [], itc: "no", gst: 18, intra: "yes" };
  if (isNew) e.no = A.nextNo("expenses", e.date);
  const mine = e.by === me.username || isNew, edit = (mine && e.status === "Submitted") || (me.approve && e.status !== "Reimbursed");
  A.open(isNew ? "New expense claim" : "Claim " + e.no + " · " + (e.byName || e.by), `<form id="f" class="form">${A.F("date", "Bill date *", e.date, "date", "required")}${A.SEL("cat", "Category *", e.cat || "", [["", "Choose…"], ...cats().map(a => [a.id, a.name])])}
    ${A.F("amount", "Total paid ₹ *", e.amount, "number", 'step="0.01" min="1" required')}${A.F("vendor", "Shop / vendor", e.vendor)}${A.F("desc", "What was it for? *", e.desc, "text", "required")}
    ${A.SEL("itc", "Bill has our GSTIN (claim GST)?", e.itc || "no", [["no", "No"], ["yes", "Yes"]])}<span id="gstF" style="display:contents"></span></form>
    <div class="sec">Receipts</div><div id="files"></div><label class="btn sm" style="margin-top:8px;display:inline-flex">Add photo or PDF<input type="file" id="up" accept="image/*,application/pdf" capture="environment" hidden ${edit ? "" : "disabled"}></label>
    ${e.reason ? `<p class="err">Rejected: ${A.esc(e.reason)}</p>` : ""}<div class="err" id="er"></div>`,
    `${(isNew || !edit) ? "" : `<button class="btn" id="rm" style="margin-right:auto;color:var(--bad)">Delete</button>`}<button class="btn" data-x>Close</button>
    ${me.approve && e.status === "Submitted" && !isNew ? `<button class="btn" id="rej">Reject</button><button class="btn pri" id="apr">Approve</button>` : ""}${edit && !(me.approve && e.status === "Submitted" && !isNew) ? `<button class="btn pri" id="sv">${isNew ? "Submit claim" : "Save"}</button>` : ""}`);
  const f = A.$("#f");
  const gstF = () => { A.$("#gstF").innerHTML = f.itc.value === "yes" ? `${A.SEL("gst", "GST rate %", String(e.gst || 18), [["5", "5"], ["12", "12"], ["18", "18"], ["28", "28"]])}${A.SEL("intra", "Shop location", e.intra || "yes", [["yes", "Uttar Pradesh"], ["no", "Other state"]])}${A.F("gstin", "Shop GSTIN", e.gstin, "text", 'maxlength="15"')}` : ""; };
  f.itc.onchange = gstF; gstF();
  const drawFiles = () => { A.$("#files").innerHTML = (e.files || []).map((x, i) => `<span class="chip" style="margin:2px">${A.esc(x.name)} <button type="button" class="lnk2" data-fn="file" data-arg="${A.esc(x.id)}">view</button>${edit ? ` <button type="button" class="lnk2" data-rf="${i}">remove</button>` : ""}</span>`).join("") || '<p class="note">No receipt attached yet.</p>'; };
  A.$("#files").onclick = ev => { const r = ev.target.closest("[data-rf]"); if (r) { e.files.splice(+r.dataset.rf, 1); drawFiles(); } };
  drawFiles();
  A.$("#up").onchange = async ev => { const file = ev.target.files[0]; ev.target.value = ""; if (!file) return; A.$("#er").textContent = "Uploading…";
    try { const data = file.type === "application/pdf" ? await dataUrl(file) : await shrink(file); const r = await A.api("file/put", { data }); e.files.push({ id: r.id, name: file.name.slice(0, 60), type: file.type }); drawFiles(); A.$("#er").textContent = ""; }
    catch (err) { A.$("#er").textContent = err.message; } };
  if (!edit) f.querySelectorAll("input,select").forEach(x => x.disabled = true);
  const collect = () => { const v = { ...e, ...Object.fromEntries(new FormData(f)) }; v.amount = +v.amount; if (v.itc === "yes") { v.gst = +v.gst; v.taxable = A.n2(v.amount / (1 + v.gst / 100)); } else { v.gst = 0; v.taxable = v.amount; } return v; };
  const sv = A.$("#sv"); if (sv) sv.onclick = async () => { if (!f.reportValidity()) return; await A.put("expenses", collect()); A.close(); A.toast(isNew ? "Claim submitted" : "Saved"); };
  const apr = A.$("#apr"); if (apr) apr.onclick = async () => { if (!f.reportValidity()) return; await A.put("expenses", { ...collect(), status: "Approved", apprBy: me.username, apprAt: new Date().toISOString() }); A.close(); A.toast("Approved"); };
  const rej = A.$("#rej"); if (rej) rej.onclick = () => { A.open("Reject " + e.no, `<form id="f" class="form">${A.F("reason", "Reason *", "", "text", "required")}</form>`, `<button class="btn" data-x>Cancel</button><button class="btn pri" id="sv">Reject</button>`);
    A.$("#sv").onclick = async () => { if (!A.$("#f").reportValidity()) return; await A.put("expenses", { ...e, status: "Rejected", reason: A.form().reason }); A.close(); A.toast("Rejected"); }; };
  const rm = A.$("#rm"); if (rm) rm.onclick = () => A.ask("Delete claim " + e.no + "?", async () => { await A.del("expenses", e.id); A.close(); });
}
const dataUrl = file => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error("Could not read file")); r.readAsDataURL(file); });
async function shrink(file) { // phone photos → ~1600px JPEG so uploads stay small
  const img = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); return c.toDataURL("image/jpeg", 0.8);
}
async function openFile(id) {
  const w = window.open("", "_blank"); try { const r = await fetch("/api/file/get?id=" + encodeURIComponent(id), { headers: { authorization: "Bearer " + (localStorage.getItem("stmd-token") || "") } }); if (!r.ok) throw new Error("Not found");
    const u = URL.createObjectURL(await r.blob()); if (w) w.location = u; else location.href = u; } catch (err) { if (w) w.close(); A.toast("Could not open receipt"); }
}
function reimburse(by) {
  const list = A.S.expenses.filter(e => e.status === "Approved" && e.by === by), total = A.n2(list.reduce((a, e) => a + +e.amount, 0)), name = list[0]?.byName || by;
  if (!A.canW("payments")) { A.toast("Ask accounts to record the payment"); return; }
  paymentForm(null, { kind: "account", to: "reimb-payable", toParty: "u:" + by, payee: name, taxable: total, gst: 0, notes: "Reimbursement: " + list.map(e => e.no).join(", "),
    after: async p => { for (const e of list) await A.put("expenses", { ...e, status: "Reimbursed", paidBy: p.id, paidOn: p.date }); A.toast(`${list.length} claim(s) marked reimbursed`); } });
}

/* spend by category × month, from the books (claims + payments + journals + bills' freight) */
function viewSpend() {
  const P = postings(A.S, A.CTX), heads = new Map(cats().map(a => [a.id, a.name])), months = [...Array(6)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5 + i); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); });
  const grid = {}; for (const e of P) { if (!heads.has(e.acct)) continue; const m = e.date.slice(0, 7); if (!months.includes(m)) continue; (grid[e.acct] ||= {})[m] = ((grid[e.acct] || {})[m] || 0) + e.amt; }
  const rows = [...heads.keys()].filter(k => grid[k]).map(k => ({ k, n: heads.get(k), v: months.map(m => grid[k][m] || 0) })).sort((a, b) => b.v.reduce((x, y) => x + y, 0) - a.v.reduce((x, y) => x + y, 0));
  const tot = months.map((_, i) => rows.reduce((a, r) => a + r.v[i], 0)), max = Math.max(1, ...tot);
  return A.head("Spend report", "Expenses by category for the last six months — from claims, bank and cash payments, and journals.", "") +
    `<div class="sheet" style="padding:16px"><div style="display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;align-items:end;height:160px">${tot.map((v, i) => `<div style="display:flex;flex-direction:column;justify-content:flex-end;height:100%;gap:4px"><small class="num" style="text-align:center">${A.inr(v).replace(/\.\d\d$/, "")}</small><div style="height:${v / max * 110}px;min-height:2px;background:var(--blue);border-radius:4px 4px 0 0"></div><small style="text-align:center;color:var(--mute)">${months[i]}</small></div>`).join("")}</div></div><br>
    <div class="sheet scroll" id="rep"><table class="stack"><thead><tr><th>Category</th>${months.map(m => `<th class="num">${m}</th>`).join("")}<th class="num">Total ₹</th></tr></thead><tbody>${rows.map(r => `<tr><td>${A.esc(r.n)}</td>${r.v.map(v => `<td class="num">${v ? A.inr(v) : "–"}</td>`).join("")}<td class="num"><b>${A.inr(r.v.reduce((a, b) => a + b, 0))}</b></td></tr>`).join("") || A.emptyRow(8, "No expenses recorded yet.")}</tbody></table></div>`;
}
