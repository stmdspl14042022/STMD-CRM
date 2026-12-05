// Monthly salary computation. Rates are defaults — editable in Payroll settings.
export const PAYROLL_DEFAULTS = {
  pfRate: 12, pfCeiling: 25000, epsRate: 8.33, edliRate: 0.5, adminRate: 0.5,   // PF ceiling ₹25,000 from 17 Sep 2026
  esiEmp: 0.75, esiEr: 3.25, esiLimit: 21000,
  wageRule: "yes"   // Labour Codes: if allowances exceed 50% of pay, the excess counts as wages for PF/ESI
};
const r0 = v => Math.round(+v || 0);
export const daysIn = month => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const EARN = [["basic", "Basic"], ["da", "Dearness allowance"], ["hra", "HRA"], ["conv", "Conveyance"], ["special", "Special allowance"], ["other", "Other allowance"]];

/**
 * emp: employee master (monthly structure + flags)
 * inp: { lop, bonus, arrears, advance, otherDed, tds, pt } for this month
 */
export function computeSlip(emp, month, inp = {}, rates = {}) {
  const R = { ...PAYROLL_DEFAULTS, ...rates }, days = daysIn(month), lop = Math.min(days, Math.max(0, +inp.lop || 0)), paid = days - lop, f = paid / days;
  const full = {}, earn = {}; let fullGross = 0, gross = 0;
  for (const [k] of EARN) { full[k] = +emp[k] || 0; fullGross += full[k]; earn[k] = r0(full[k] * f); gross += earn[k]; }
  const bonus = r0(inp.bonus), arrears = r0(inp.arrears); gross += bonus + arrears;
  const core = earn.basic + earn.da, monthPay = gross - bonus;            // bonus is excluded from "wages"
  const wages = R.wageRule === "yes" ? Math.max(core, r0(monthPay / 2)) : core;
  // PF
  let eePF = 0, erPF = 0, eps = 0, erEPF = 0, edli = 0, admin = 0;
  if (emp.pf === "yes") {
    const pfWage = emp.pfOn === "full" ? wages : Math.min(wages, R.pfCeiling), capped = Math.min(wages, R.pfCeiling);
    eePF = r0(pfWage * R.pfRate / 100); erPF = r0(pfWage * R.pfRate / 100);
    eps = emp.eps === "no" ? 0 : r0(capped * R.epsRate / 100); erEPF = erPF - eps;
    edli = r0(capped * R.edliRate / 100); admin = r0(pfWage * R.adminRate / 100);
  }
  // ESI: eligibility on full-month gross; contributions rounded up
  let eeESI = 0, erESI = 0; const esiOn = emp.esi === "yes" || (emp.esi !== "no" && fullGross <= R.esiLimit);
  if (esiOn) { const base = R.wageRule === "yes" ? Math.max(monthPay, wages) : monthPay; eeESI = Math.ceil(base * R.esiEmp / 100); erESI = Math.ceil(base * R.esiEr / 100); }
  const pt = r0(inp.pt ?? emp.pt), tds = r0(inp.tds ?? emp.tds), adv = r0(inp.advance), other = r0(inp.otherDed);
  const ded = eePF + eeESI + pt + tds + adv + other, net = gross - ded;
  return { days, lop, paid, earn, bonus, arrears, gross, wages, eePF, erPF, eps, erEPF, edli, admin, esiOn, eeESI, erESI, pt, tds, adv, other, ded, net,
    erCost: erPF + edli + admin + erESI, ctc: gross + erPF + edli + admin + erESI };
}
export function runTotals(lines) {
  const t = { gross: 0, net: 0, eePF: 0, erPF: 0, eeESI: 0, erESI: 0, pt: 0, tds: 0, adv: 0, other: 0 };
  for (const l of lines) { const s = l.slip; t.gross += s.gross; t.net += s.net; t.eePF += s.eePF; t.erPF += s.erPF + s.edli + s.admin; t.eeESI += s.eeESI; t.erESI += s.erESI; t.pt += s.pt; t.tds += s.tds; t.adv += s.adv + s.other; }
  return t;
}
