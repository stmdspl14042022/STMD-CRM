// Finds the party or ledger a bank statement line is about, from the name written in its narration.
// Pure functions (no DOM), so they can be tested on their own.

const STOP = new Set(["M", "S", "MS", "PVT", "PRIVATE", "PRIVET", "P", "LTD", "LIMITED", "LLP", "THE", "CO", "COMPANY", "INDIA", "LNDIA", "AND"]);
export const tokens = s => String(s || "").toUpperCase().replace(/&/g, " AND ").replace(/[^A-Z0-9]+/g, " ").trim().split(" ").filter(w => w && !STOP.has(w));

/* Words in a narration that point to a ledger when no party name is found. [regex, ledger id] — first hit wins. */
const ALIASES = [
  [/\b(GST CHARGES?|BANK CHARGES?|CHGS?|CHARGES?|COMMISSION|SMS ALERT|AMC|LEDGER FOLIO|MIN BAL)\b/, "x-bank-charges"],
  [/\b(EPFO|PROVIDENT|PF)\b/, "pf-payable"], [/\bESIC?\b/, "esi-payable"],
  [/\b(TDS|CBDT|OLTAS)\b/, "tds-payable"],
  [/\b(SALARY|SALARIES|SAL|PAYROLL|WAGES)\b/, "salary"],
  [/\bRENT\b/, "x-rent"],
  [/\b(MAINTANANCE|MAINTENANCE|REPAIRS?)\b/, "x-repairs-maintenance"],
  [/\b(PROFESSIONAL|LEGAL|AUDIT FEES?)\b/, "x-professional-fees"],
  [/\b(ELECTRICITY|UPPCL|NPCL|DISCOM)\b/, "x-electricity"],
  [/\b(AIRTEL|JIO|VODAFONE|BSNL|BROADBAND|INTERNET)\b/, "x-telephone-internet"],
  [/\b(COURIER|POSTAGE)\b/, "x-courier-postage"],
  [/\b(INDIRECT EXPENSES?|OTHER EXPENSES?|MISC)\b/, "x-miscellaneous-expenses"]
];

/** Build a matcher once per run. parties: [{id,name,type}], ledgers: [{id,name,group}] (leave out debtors, creditors and the bank itself). */
export function makeMatcher(parties, ledgers) {
  const mk = (kind, x) => { const t = tokens(x.name); return { kind, x, t, j: t.join(""), s: " " + t.join(" ") + " " }; };
  const P = parties.map(p => mk("party", p)).filter(c => c.j.length >= 3), L = ledgers.map(a => mk("ledger", a)).filter(c => c.j.length >= 3);
  const ids = new Set(ledgers.map(a => a.id));
  const best = (cands, s, j) => {
    let top = [], len = 0;
    for (const c of cands) {
      const hit = s.includes(c.s) || (c.j.length >= 8 && j.includes(c.j)); if (!hit) continue;
      if (c.j.length > len) { top = [c]; len = c.j.length; } else if (c.j.length === len && !top.some(t => t.x.id === c.x.id)) top.push(c);
    }
    return top.length === 1 ? top[0] : top.length > 1 ? { ambiguous: top.map(t => t.x.name) } : null;
  };
  /** -> {kind:"party"|"ledger", id, name, how} | {ambiguous:[names]} | null */
  return desc => {
    const t = tokens(desc), s = " " + t.join(" ") + " ", j = t.join("");
    const p = best(P, s, j); if (p) return p.ambiguous ? p : { kind: "party", id: p.x.id, name: p.x.name, type: p.x.type, how: "name in narration" };
    const l = best(L, s, j); if (l) return l.ambiguous ? l : { kind: "ledger", id: l.x.id, name: l.x.name, how: "ledger name in narration" };
    const u = " " + String(desc || "").toUpperCase().replace(/[^A-Z0-9]+/g, " ") + " ";
    for (const [re, id] of ALIASES) if (re.test(u) && ids.has(id)) { const a = ledgers.find(x => x.id === id); return { kind: "ledger", id, name: a.name, how: "keyword" }; }
    return null;
  };
}

export const modeOf = d => /neft/i.test(d) ? "NEFT" : /rtgs/i.test(d) ? "RTGS" : /imps/i.test(d) ? "IMPS" : /upi/i.test(d) ? "UPI" : /chq|cheque|clg/i.test(d) ? "Cheque" : "NEFT";
