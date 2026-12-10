# STMD Stock, Billing & Finance (Netlify)

Stock, orders, GST invoices with automatic e-invoice / e-way bill, plus **Books** (double-entry accounting), **Expense** (claims with receipts) and **Payroll** (PF, ESI, payslips) for STMD Semiconductor Pvt Ltd. Each person signs in with their own username; their role decides what they see.

## What's inside

| Path | What it does |
|---|---|
| `public/index.html` | The app (all screens) |
| `public/gst-core.js` | GST maths and the NIC e-invoice JSON, shared by the browser and the server |
| `public/books-core.js` | Accounting engine: postings, trial balance, P&L, balance sheet, ledgers, outstanding, GST returns |
| `public/payroll-core.js` | Salary computation: LOP, PF (₹25,000 ceiling), EPS, EDLI, ESI, 50% wage rule |
| `public/books.js`, `cheques.js`, `returns.js`, `expense.js`, `payroll.js`, `admin.js` | Screens for each module |
| `netlify/functions/api.mjs` | Server: sign-in, data storage (Netlify Blobs), e-invoice and e-way bill calls |
| `netlify/functions/lib/gsp.mjs` | GSP connection: **test** mode (simulated) or **nic** mode (live) |

## 1. Deploy (same way as TaskDesk)

1. Create a new **private** GitHub repo, e.g. `stmd-crm`, and upload all these files (keep the folders).
2. In Netlify: **Add new project → Import from GitHub →** pick the repo. Build settings are read from `netlify.toml`, so leave them as they are.
3. In **Project configuration → Environment variables**, add `APP_PASSWORD` (the first admin password) and `SESSION_SECRET` (any long random text).
4. Deploy. Open the site and sign in as **admin** with the `APP_PASSWORD`. Change it at once (Password, bottom left).
5. **E-Invoice & E-Way Bill → Settings → Load backup**: choose `STMD_CRM_starting_data.json` to load the 164 parts.
6. **Users & roles**: add a login for each person.

| Role | Sees and changes |
|---|---|
| Admin | Everything, including users, backups and settings |
| Accounts | Books, invoices, e-invoices, payroll, expense approval; reads stock and production |
| Sales | Customers, customer orders, invoices, e-invoices; reads stock and production |
| Store | Parts, purchase orders, incoming goods, BOMs and production; reads orders, invoices and purchase bills |

Everyone can file their own expense claims; Admin and Accounts approve them.

The app starts in **test mode**. IRNs are simulated and marked "Test", and invoices print "TEST, NOT VALID". Use this to try the full flow.

## 2. Go live with your GSP

1. Sign an API plan with a GSP that offers **NIC-standard e-invoice APIs** (the same encrypted API as the government sandbox).
2. On **einvoice1.gst.gov.in → API Registration → User Credentials → Create API User**, select that GSP and create an API username and password.
3. From the GSP, get: the API base URL (sandbox first), client ID and secret, any extra headers they need, and the NIC public key.
4. Add these Netlify environment variables, then **redeploy**:

| Variable | Value |
|---|---|
| `GSP_MODE` | `nic` |
| `GSP_BASE_URL` | GSP URL, e.g. their sandbox URL first |
| `GSP_CLIENT_ID` / `GSP_CLIENT_SECRET` | from the GSP |
| `GSP_EXTRA_HEADERS` | only if the GSP asks for more headers, as JSON, e.g. `{"gspappid":"…","gspappsecret":"…"}` |
| `EINV_USERNAME` / `EINV_PASSWORD` | the API user created on the e-invoice portal |
| `NIC_PUBLIC_KEY` | the public key text from the GSP / NIC (one line is fine) |
| `GSTIN` | `09ABICS2808L1ZX` (default) |

Test against the GSP **sandbox** first. Once a sandbox invoice gets an IRN, change `GSP_BASE_URL` to production.

## Excel bulk upload

Parts Master, Customers & vendors, Employees, Bills of materials, Purchase orders, Customer orders, Incoming (purchase and import invoices) and Sales invoices each have **⬇ Excel** (the records on screen, in the upload format) and **⬆ Excel upload**. The upload reads .xlsx, .xls or .csv, checks every row and shows a preview (new / update / errors with row numbers); only rows without errors are saved, in one request to `/api/bulk`.

- Parts match on part code, parties on GSTIN (or name), employees on employee code: matching rows update, others are added. A column left out of the sheet keeps the saved value.
- BOM rows are one component each; rows with the same item and version make one BOM, replacing a saved BOM of that item and version.
- Order rows are one line each; rows with the same number make one order. A blank number takes the next number. Numbers already in the app are rejected.
- Purchase invoices (Incoming): one row per item; rows with the same vendor and vendor invoice no. make one invoice. A vendor invoice already in Incoming is rejected. Stock goes to Receive into.
- Sales invoices: one row per item, grouped by invoice number (or customer + date + PO ref. when blank). Saved without an IRN unless an IRN made elsewhere is entered; generate IRNs in E-Invoice & E-Way Bill. Low stock shows as a warning, not an error. The server only lets bulk upload add new invoices, never overwrite one.
- The books (bills, receipts, payments, journals) are not bulk-uploaded.

Code: `public/bulk.js` (column specs, checks, preview, and a small .xlsx writer for downloads).

## Type-ahead search in every picker

Every customer/vendor, part, component, BOM, ledger, order and state drop-down (and any other list with 8+ entries) is a type-ahead box: type any letters of the code, name or GSTIN and matching entries are suggested at once. Use ↑/↓ and Enter, or click. This lives in `public/combo.js`, loaded from `index.html`; add `data-nocombo` to a `<select>` to keep it as a plain drop-down.

## Screens at a glance

- **Purchase Orders:** tabs for *Pending orders* and *Completed orders* (fully received or cancelled).
- **Incoming:** tabs for *Import invoices* and *Purchase invoices*; each goods receipt has an Invoice type.
- **Customer Orders:** four tabs: *Component pending / complete* and *Finished good pending / complete*. An order with both kinds of item shows in both.
- **Sales invoice** (was Outgoing): each invoice has a **Payment terms** field, filled from the customer's terms and printed on the invoice.
- The menu shows no pending-work counts.

## How it works day to day

- **New invoice → Save** keeps it without an IRN, so you can check it. If the IRN was already generated elsewhere (portal, Tally), open **E-invoice already generated elsewhere?** on the invoice, or press **Enter IRN** in the GST register, type the IRN, Ack no. and e-way bill no., and Save. Nothing is sent to the portal. **Generate IRN** (on the invoice, or on its row in the GST register) saves any changes and gets the IRN, Ack number and QR code in a few seconds. If a vehicle number or transporter ID was entered, the e-way bill comes back too.
- Invoices over ₹50,000 with no transport details get a prompt: **Add transport & generate**.
- **Cancel IRN** works within 24 hours of generation (an IRP rule). After that, issue a credit note. Cancel the e-way bill on the e-way bill portal.
- If the portal refuses an invoice, the reason shows on the invoice row (e.g. an invalid HSN). Fix the customer or part details, then press **Generate IRN** again.
- **Offline fallback:** the GST register can still download the bulk-upload JSON if the portal or GSP is down.
- **Backups:** Settings → Download backup (JSON of everything).

## Production (decoders, drivers, modules, chargers)

Stores: **Main store** (what you bill from), **Production store** (material for production) and **At SMT vendor** (kits lying with the SMT job worker). Every stock screen shows them separately.

1. **Parts Master:** add bare PCBs as Components, each SMT-assembled PCB as a **Patch board**, and each product as a **Finished good** (Decoder, Driver, Module or Charger).
2. **Bills of materials:** a patch board's BOM lists what the SMT vendor places (bare PCB + SMT parts) and the SMT charge per board. A product's BOM lists the patch board plus the parts assembled in-house, and labour per unit.
3. **Production planning:** demand = open customer orders + any extra target you type in. It shows how many to assemble, which patch boards to send for SMT, what to issue from the main store and what to buy. One click creates production orders, or a purchase order delivered to the production store. Main-store (trading) stock is not counted for production.
4. **Production store:** production components and PCBs are bought and received **straight into the production store**. Purchase orders have "Deliver to: Production store", and goods received against them land there automatically. Parts marked "Receive into: Production store" in Parts Master default there too. Issuing from or returning to the main store is still possible but optional.
5. **SMT job work:** send the kit to the SMT vendor and print the job-work delivery challan (rule 55). When boards come back, **Receive patch boards**; the kit used is worked out from the BOM. **Close order** to return or write off leftover kit. Enter the vendor's invoice under Purchase bills → "SMT / job work charges".
6. **Production orders:** assemble from the production store; **Complete production** asks for the **good quantity** and the **rejected quantity**. Good units go to the main store for billing. Rejected units go to a separate **Rejected** store: they show in their own column on Stock, can't be invoiced and aren't counted in stock value. The batch's full cost (parts and labour for every unit built) is spread over the good units. No failure reasons are recorded.

## Market returns (field failures and repairs)

**Production → Market returns** tracks failed units sent back by customers.

1. **Record market return:** customer, product, quantity received and the customer's challan or reference. The units go into a separate **Market returns** store, shown in its own column on Stock and not counted as good stock or stock value.
2. **Issue components:** parts used to repair them, from the production store (or main store). Stock goes down and the value is shown against the return.
3. For each failed unit, record **Repaired → back to customer**, **Repaired → main store** (good stock again) or **Scrap**.
4. **Issue replacement:** a unit from fresh production goes from the main store to the customer, without an invoice.

Each return shows units still **at repair** and units still **owed to the customer**, and closes itself when both reach zero. The screen also totals returns by customer and by product, with the value of components used, and downloads as CSV. Store and Admin can record; Sales and Accounts can view.

## Dashboard

Click any tile or tab: **Month sales** (12-month chart, click a month for its invoices, top customers and items), **Stock** (search, filters, click a part for every movement), **Purchase orders** (pending items, late orders), **Purchase bills** (unpaid by age), **Ledger** (any ledger, by month) and **Statement** (any customer or vendor, printable). Each person sees only the tabs their role allows.

## Running alongside Tally (first 3 months)

1. Pick a start date, e.g. **1 January 2027**. In **Books → Ledgers & opening → Opening balances**, set it as the books start date.
2. From Tally's closing balances on the day before, enter: each customer's and vendor's balance, bank and cash, capital, loans, duties & taxes, and other ledgers (Edit on each ledger). Stock comes from the opening quantities in the Parts Master.
3. The header shows **Opening balances tally** when Dr = Cr. Until then the balance sheet shows the difference.
4. Each month, compare the trial balance, GST figures and party balances with Tally. When they match for three months, Tally can stop.

Books details:
- Sales, purchase bills, receipts, payments, journals, approved expense claims and approved pay runs post automatically.
- Stock is valued at the purchase rate in the Parts Master. Stock moves only through Incoming (GRN) and invoices, so link each purchase bill to its goods receipt.
- Import bills record the assessable value in ₹ at your exchange rate. Customs duty goes to a direct-expense ledger, and customs IGST goes to input credit.
- Not built yet: credit and debit notes (sales returns), bank reconciliation, fixed-asset depreciation (use a journal for now), and TDS returns.

## Bank statements (weekly)

**Books → Bank statements → Upload statement.** Upload the bank's own Excel (.xlsx/.xls) or CSV, or the `STMD_Bank_Statement_Template.xlsx` (also downloadable from the Template button). Columns are recognised by name (Date, Narration, Cheque/Ref, Withdrawal, Deposit, Balance), and lines already uploaded are skipped.

- **To match:** lines equal to a receipt or payment in the books (same amount, within 10 days, UTR/party name as tie-breakers) are suggested. Click Accept or Accept all.
- **Not in books:** click **Record receipt / Record payment**. The form is pre-filled, guessing the customer or vendor from the narration, and bank charges, PF, ESI, TDS, rent, electricity and telephone from keywords.
- **In books, not in bank:** cheques not yet presented and deposits not yet credited.
- **Reconciliation (BRS):** books balance ± those items = bank balance, with the difference shown.

## Cheques

**Books → Cheques** lists every cheque received from customers and every cheque we issue. Record a cheque under **Money in** or **Money out** with Mode = **Cheque**. The form then asks for the cheque no., cheque date, the bank it is drawn on (for cheques received) and its status.

- **Received:** In hand → Deposited → Cleared, or Bounced. **Issued:** Issued → Cleared, or Bounced / Stopped. Move a cheque along with one click on the Cheques screen; each step records its date.
- **Bounced or stopped** cancels the receipt or payment, so it drops out of the books and the invoice or bill shows as due again. Record any bounce charges under Money out.
- A cheque matched to a line on an uploaded bank statement shows as **Cleared** automatically.
- A cheque dated later than today is flagged **Post-dated**. The tiles show cheques in hand, deposited but not cleared, issued but not cleared, post-dated cheques due in the next 7 days, and bounces this month. Download CSV gives the full register.
- The receipt or payment still posts to the books on its voucher date. For a post-dated cheque, use the cheque date as the voucher date if it should stay out of the books until then.

## Payroll notes

- Defaults: PF 12% on wages up to ₹25,000 (from 17 Sep 2026), EPS 8.33%, EDLI 0.5%, admin 0.5%, ESI 0.75% / 3.25% up to ₹21,000 gross. Change them under **Employees → PF / ESI rates**.
- The Labour Codes 50% rule is applied: if allowances are more than half of pay, the excess counts as wages for PF and ESI. Confirm how PF should treat this with your CA.
- Uttar Pradesh has no professional tax. Monthly TDS is entered per employee.
- Approving a pay run posts salary, PF, ESI and TDS liabilities to the books. **Pay salaries** records the bank payment. A bank-transfer CSV and a PF / ESI summary CSV are available on each approved run.

## Security notes

- GSP and portal passwords live only in Netlify environment variables, never in the browser.
- Each user has their own password (stored hashed). The server enforces roles, not just the screens.
- Salary and books data are never sent to Store, Sales or Staff logins.
- Receipts (photos and PDFs) are stored privately in Netlify Blobs.
