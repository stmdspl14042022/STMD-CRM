// Cheque register: cheques received from customers and cheques issued to vendors and others.
// Cheque details live on the receipt / payment voucher (Mode = Cheque); this screen lists them and moves their status along.
import { allAccounts } from "./books-core.js";
import { receiptForm, paymentForm, CHQ_BAD } from "./books.js";

let A, tab = "in", filt = "open";
export function init(app) {
  A = app;
  A.VIEWS.push({ k: "cheques", t: "Cheques", g: "Books", need: "receipts", roles: ["admin", "accounts"], o: 55 });
  A.R.cheques = view;
  Object.assign(A.fns, {
    ctab: t => { tab = t; A.render(); }, cfilt: x => { filt = x; A.render(); },
    cstep: arg => { const [src, id, st] = arg.split("|"); step(src, id, st); },
    copen: arg => { const [src, id] = arg.split("|"); const d = A.S[src].find(x => x.id === id); (src === "receipts" ? receiptForm : paymentForm)(d); },
    cnew: () => tab === "in" ? receiptForm(null, { mode: "Cheque" }) : paymentForm(null, { mode: "Cheque" }),
    ccsv: () => A.save(`STMD_cheques_${tab === "in" ? "received" : "issued"}_${A.today()}.csv`, csv())
  });
  const old = A.badges; A.badges = () => ({ ...(old ? old() : {}), cheques: A.canR("receipts") ? all("receipts").filter(c => c.st === "In hand" && c.chqDate <= A.today()).length : 0 });
}
const aName = id => (allAccounts(A.S).find(a => a.id === id) || {}).name || id || "";
/** cheque rows with an effective status: a cheque matched on an uploaded bank statement counts as cleared */
function all(src) {
  const inBank = new Set((A.S.bankst || []).filter(l => l.match && l.match.src === src).map(l => l.match.id));
  return (A.S[src] || []).filter(d => d.mode === "Cheque").map(d => {
    let st = d.chqStatus || (src === "receipts" ? "In hand" : "Issued"), bank = false;
    if (!CHQ_BAD.includes(st) && st !== "Cleared" && inBank.has(d.id)) { st = "Cleared"; bank = true; }
    const party = src === "receipts" ? A.PT(d.party).name : d.kind === "vendor" ? A.PT(d.party).name : d.payee || aName(d.to);
    return { d, src, st, bank, party, chqDate: d.chqDate || d.date, amt: +d.amount || 0 };
  });
}
const CHIP = { "In hand": "v", Issued: "v", Deposited: "warn", Cleared: "ok", Bounced: "bad", Stopped: "bad" };
const chip = s => `<span class="chip ${CHIP[s] || ""}">${A.esc(s)}</span>`;
const isOpen = c => !["Cleared", "Bounced", "Stopped"].includes(c.st);
const sum = l => l.reduce((a, c) => a + c.amt, 0);

function view() {
  const t = A.today(), mon = t.slice(0, 7), week = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const rin = all("receipts"), rout = all("payments"), rows0 = tab === "in" ? rin : rout;
  const rows = rows0.filter(c => filt === "all" || (filt === "open" ? isOpen(c) : filt === "pdc" ? c.chqDate > t && isOpen(c) : c.st === filt))
    .filter(c => A.inFYd(c.chqDate)).filter(c => A.match(c.d.ref, c.party, c.d.no, c.d.chqBank, c.st)).sort((a, b) => b.chqDate.localeCompare(a.chqDate) || String(b.d.no).localeCompare(String(a.d.no)));
  const hand = rin.filter(c => c.st === "In hand"), dep = rin.filter(c => c.st === "Deposited"), iss = rout.filter(c => c.st === "Issued");
  const bounced = [...rin, ...rout].filter(c => CHQ_BAD.includes(c.st) && (c.d.chqBounce || c.d.date || "").startsWith(mon)), pdc = rin.filter(c => isOpen(c) && c.chqDate > t && c.chqDate <= week);
  const kpi = (l, list, sub) => `<div class="kpi"><span>${l}</span><b>₹${A.inr(sum(list))}</b><small>${list.length} cheque${list.length === 1 ? "" : "s"}${sub ? " · " + sub : ""}</small></div>`;
  const filters = (tab === "in" ? [["open", "Not cleared"], ["In hand", "In hand"], ["Deposited", "Deposited"], ["pdc", "Post-dated"], ["Cleared", "Cleared"], ["Bounced", "Bounced"], ["all", "All"]]
    : [["open", "Not cleared"], ["pdc", "Post-dated"], ["Cleared", "Cleared"], ["Bounced", "Bounced"], ["Stopped", "Stopped"], ["all", "All"]]);
  if (!filters.some(([k]) => k === filt)) filt = "open";
  const next = c => { const a = (st, l, pri) => `<button class="btn sm${pri ? " pri" : ""}" data-fn="cstep" data-arg="${c.src}|${A.esc(c.d.id)}|${st}">${l}</button>`;
    if (!A.canW(c.src)) return "";
    if (c.st === "In hand") return a("Deposited", "Deposited", 1) + " " + a("Bounced", "Bounced");
    if (c.st === "Deposited") return a("Cleared", "Cleared", 1) + " " + a("Bounced", "Bounced");
    if (c.st === "Issued") return a("Cleared", "Cleared", 1) + " " + a("Bounced", "Bounced") + " " + a("Stopped", "Stop");
    return ""; };
  const stDate = c => { const d = c.d; return c.bank ? "matched in bank statement" : c.st === "Deposited" && d.chqDep ? "on " + A.dmy(d.chqDep) : c.st === "Cleared" && d.chqClr ? "on " + A.dmy(d.chqClr) : CHQ_BAD.includes(c.st) && d.chqBounce ? "on " + A.dmy(d.chqBounce) : ""; };
  return A.head("Cheques", "Cheques received from customers and cheques we issue. Record them under Money in / Money out with Mode = Cheque. A bounced or stopped cheque cancels its voucher, so the invoice or bill shows as due again.",
    A.search("Search cheque no., party…") + `<button class="btn" data-fn="ccsv">Download CSV</button>${A.canW(tab === "in" ? "receipts" : "payments") ? `<button class="btn pri" data-fn="cnew">${tab === "in" ? "Record cheque received" : "Record cheque issued"}</button>` : ""}`) +
    `<div class="kpis">${kpi("Received, in hand", hand, hand.filter(c => c.chqDate > t).length ? hand.filter(c => c.chqDate > t).length + " post-dated" : "")}${kpi("Deposited, awaiting clearance", dep)}${kpi("Issued, not yet cleared", iss)}${kpi("Post-dated due in 7 days", pdc)}${kpi("Bounced / stopped this month", bounced)}</div>
    <div class="sheet"><div class="dtabs scroll" role="tablist">${[["in", "Received", rin.filter(isOpen).length], ["out", "Issued", rout.filter(isOpen).length]].map(([k, l, n]) => `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}" data-fn="ctab" data-arg="${k}">${l}${n ? ` <em>${n}</em>` : ""}</button>`).join("")}</div>
    <div class="tools" style="padding:10px 12px 0">${filters.map(([k, l]) => `<button class="btn sm${k === filt ? " pri" : ""}" data-fn="cfilt" data-arg="${A.esc(k)}">${l}</button>`).join(" ")}</div>
    <div class="dbody scroll"><table class="stack" id="ctbl"><thead><tr><th>Cheque no.</th><th>Cheque date</th><th>${tab === "in" ? "From" : "To"}</th><th>${tab === "in" ? "Drawn on / deposited into" : "Issued from"}</th><th>Voucher</th><th class="num">Amount ₹</th><th>Status</th><th></th></tr></thead><tbody>${rows.map(c => `<tr>
      <td><b>${A.esc(c.d.ref || "—")}</b></td><td>${A.dmy(c.chqDate)}${c.chqDate > t && isOpen(c) ? ` <span class="chip warn">Post-dated</span>` : ""}</td><td>${A.esc(c.party)}</td>
      <td>${tab === "in" ? `${A.esc(c.d.chqBank || "")}<span class="sub">${A.esc(aName(c.d.acct))}</span>` : A.esc(aName(c.d.acct))}</td>
      <td><button class="lnk2" data-fn="copen" data-arg="${c.src}|${A.esc(c.d.id)}">${A.esc(c.d.no)}</button><span class="sub">${A.dmy(c.d.date)}</span></td>
      <td class="num">${A.inr(c.amt)}</td><td>${chip(c.st)}<span class="sub">${stDate(c)}</span></td><td class="num" style="white-space:nowrap">${next(c)}</td></tr>`).join("") || A.emptyRow(8, tab === "in" ? "No cheques received here. Record one under Money in with Mode = Cheque." : "No cheques issued here. Record one under Money out with Mode = Cheque.")}</tbody>
      ${rows.length ? `<tfoot><tr><td colspan="5"><b>Total</b></td><td class="num"><b>${A.inr(sum(rows))}</b></td><td colspan="2"></td></tr></tfoot>` : ""}</table></div></div>`;
}
function step(src, id, st) {
  const d = A.S[src].find(x => x.id === id); if (!d) return;
  const bad = CHQ_BAD.includes(st), what = src === "receipts" ? "invoice" : "bill", key = st === "Deposited" ? "chqDep" : st === "Cleared" ? "chqClr" : "chqBounce";
  A.open(`Cheque ${d.ref || ""} · ${st}`, `<form id="cf" class="form">${A.F("on", (st === "Stopped" ? "Stopped" : st) + " on *", A.today(), "date", "required")}${bad ? A.F("why", "Note (optional)", "", "text") : ""}</form>
    ${bad ? `<p class="note">Voucher ${A.esc(d.no)} will be cancelled, so it no longer counts in the books and the ${what} it paid shows as due again.${src === "receipts" ? " Bank charges for the bounce can be recorded under Money out." : ""}</p>` : ""}<div class="err" id="cer"></div>`,
    `<button class="btn" data-x>Back</button><button class="btn pri" id="cok" ${bad ? 'style="background:var(--bad);border-color:var(--bad)"' : ""}>Mark ${st.toLowerCase()}</button>`);
  A.$("#cok").onclick = async () => { const g = A.$("#cf"); if (!g.reportValidity()) return; const on = g.on.value;
    const v = { ...d, chqStatus: st, [key]: on }; if (bad) { v.status = "Cancelled"; if (g.why.value) v.notes = [d.notes, `Cheque ${st.toLowerCase()} on ${A.dmy(on)}: ${g.why.value}`].filter(Boolean).join("\n"); }
    await A.put(src, v); A.close(); A.toast(`Cheque ${d.ref || ""} marked ${st.toLowerCase()}`); };
}
function csv() {
  const rows = all(tab === "in" ? "receipts" : "payments").sort((a, b) => a.chqDate.localeCompare(b.chqDate));
  const q = v => { v = String(v ?? ""); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return [["Cheque no", "Cheque date", tab === "in" ? "From" : "To", "Drawn on", "Bank account", "Voucher", "Voucher date", "Amount", "Status", "Deposited on", "Cleared on", "Bounced/stopped on"],
    ...rows.map(c => [c.d.ref, c.chqDate, c.party, c.d.chqBank, aName(c.d.acct), c.d.no, c.d.date, c.amt, c.st + (c.bank ? " (bank statement)" : ""), c.d.chqDep, c.d.chqClr, c.d.chqBounce])].map(r => r.map(q).join(",")).join("\n");
}
