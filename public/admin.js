// Admin: users & roles.
let A;
const HELP = {
  admin: "Everything, including users, backups and settings",
  accounts: "Books, invoices, GST, expense approval and payroll; reads stock",
  sales: "Customers, customer orders, invoices and e-invoices; reads stock",
  store: "Parts, purchase orders and incoming goods; reads orders and invoices",
  hr: "Employees, pay runs and expense approval",
  staff: "Only their own expense claims"
};
export function init(app) {
  A = app;
  A.VIEWS.push({ k: "users", t: "Users & roles", g: "Admin", roles: ["admin"] });
  A.R.users = viewUsers;
  A.fns.user = u => userForm(u ? A.S.users.find(x => x.username === u) : null);
  A.fns.settings = () => A.$("[data-act=co]") ? A.$("[data-act=co]").click() : null;
}
function viewUsers() {
  const rows = A.S.users.slice().sort((a, b) => (a.active === false) - (b.active === false) || a.username.localeCompare(b.username));
  return A.head("Users & roles", "Each person signs in with their own username. Their role decides what they can see and change.", `<button class="btn" data-act="co">Company & e-invoice settings</button><button class="btn pri" data-fn="user">Add user</button>`) +
    `<div class="sheet scroll"><table class="stack"><thead><tr><th>Username</th><th>Name</th><th>Role</th><th>Can</th><th></th></tr></thead><tbody>${rows.map(u => `<tr><td><b>${A.esc(u.username)}</b>${u.active === false ? " " + A.chip("Disabled") : ""}</td><td>${A.esc(u.name)}</td><td>${A.chip(A.S.roles[u.role] || u.role)}</td><td>${A.esc(HELP[u.role] || "")}</td><td class="num"><button class="btn sm" data-fn="user" data-arg="${A.esc(u.username)}">Edit</button></td></tr>`).join("")}</tbody></table></div>
    <p class="note">Disable a user who leaves — their records and claims stay. Passwords are stored hashed; nobody can see them, so use Edit to set a new one if someone forgets.</p>`;
}
function userForm(u) {
  const isNew = !u; u = u || { role: "staff", active: true };
  A.open(isNew ? "Add user" : "Edit " + u.username, `<form id="f" class="form">${A.F("username", "Username *", u.username, "text", `required pattern="[a-z0-9._-]{3,30}" ${isNew ? "" : "readonly"} autocapitalize="none"`)}${A.F("name", "Full name *", u.name, "text", "required")}
    ${A.SEL("role", "Role *", u.role, Object.entries(A.S.roles).map(([k, v]) => [k, v]))}${A.SEL("active", "Access", u.active === false ? "no" : "yes", [["yes", "Active"], ["no", "Disabled"]])}
    ${A.SEL("emp", "Linked employee (optional)", u.emp || "", [["", "— none —"], ...(A.S.employees || []).map(e => [e.id, e.code + " · " + e.name])])}
    ${A.F("password", isNew ? "Password * (8+ characters)" : "New password (leave blank to keep)", "", "password", `${isNew ? "required" : ""} minlength="8" autocomplete="new-password"`)}</form><p class="note" id="rh"></p><div class="err" id="er"></div>`,
    `<button class="btn" data-x>Cancel</button><button class="btn pri" id="sv">Save</button>`);
  const f = A.$("#f"), h = () => A.$("#rh").textContent = HELP[f.role.value] || ""; f.role.onchange = h; h();
  A.$("#sv").onclick = async () => { if (!f.reportValidity()) return; const v = A.form(); v.username = v.username.trim().toLowerCase(); v.active = v.active === "yes"; if (!v.password) delete v.password;
    try { const r = await A.api("users", { user: v }); A.S.users = r.users; A.close(); A.toast("User saved"); A.render(); } catch (e) { A.$("#er").textContent = e.message; } };
}
