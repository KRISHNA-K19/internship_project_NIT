# கைமணம் (Kaimanam Foods)
### *கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!*
**Order-to-Audit Food Manufacturing & Distribution ERP**  
*CDI NIT Trichy Internship Project | Final Production Release*

---

## 1. Executive Summary & Brand Identity
**கைமணம்** (*Kaimanam Foods*) is a specialized Order-to-Audit ERP platform engineered specifically for South Indian snack manufacturers (Murukku, Mixture, Ribbon Pakoda). The system provides end-to-end operational traceability across procurement, Bill of Materials (BOM) production runs, mobile salesman order booking, warehouse stock reservation, GST invoicing, payment collection, decoupled returns, and audit reporting.

- **Primary Brand:** **கைமணம்**
- **Official Tagline:** **கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!**
- **Design Aesthetic:** **சுழல் (Suzhal - The Spiral Thread)** visual identity: authentic Tamil typography in Neeli Indigo (`#23386B`), Murukku Gold (`#D9A21B`) continuous traceability thread, flour canvas (`#F6F4EF`), ink typography (`#1B1F2A`), and distinct problem semantics (red square-notched bar `#C2362B` for stock shortages; plum diamond `◆` `#7A3E94` for recipe variances).

---

## 2. Technical Architecture & Tech Stack

| Component | Technology | Rationale |
| :--- | :--- | :--- |
| **Frontend Framework** | **Next.js 14 (App Router)** | Server and Client components optimized for sub-second mobile order entry, responsive tablet interfaces, and desktop financial workstations. |
| **Database & Auth** | **PostgreSQL 15 (Supabase)** | Strict relational integrity, Row-Level Security (RLS), atomic stored procedures (RPCs), and immutable ledgering. |
| **Styling & Icons** | **Tailwind CSS + Lucide React** | Touch-friendly mobile/tablet tap targets, print media stylesheets (`@media print`), and semantic variance badging. |
| **Accounting Precision** | **Integer Paisa (64-bit)** | All monetary amounts stored as integer paise (`₹1.00 = 100 paise`), eliminating IEEE-754 floating-point rounding errors. |
| **Test Automation** | **Puppeteer Core + Docker CLI** | Automated screenshot capture, end-to-end regression suites, and database state verification. |

---

## 3. Quickstart & Local Setup

### Prerequisites
- Node.js 18+ or 20+
- Docker Desktop (running)
- Supabase CLI

### Setup Commands
```bash
# 1. Clone repository and install dependencies
cd "INTERNSHIP PROJECT"
npm install

# 2. Start local Supabase Docker stack (PostgreSQL on port 54322, API gateway on 54321)
npx supabase start

# 3. Apply database schema, migrations, and seed data
npm run db:reset

# 4. Create authenticated test persona users
npm run db:seed-users

# 5. Run end-to-end benchmark verification
npm run test:regression

# 6. Start Next.js development server
npm run dev
```
Open **[http://localhost:3000](http://localhost:3000)** in your browser.

---

## 4. Test Persona Credentials & 1-Click Logins
The login page at `/login` provides instant **1-Click Persona Login** buttons:

| Role | Email | Password | Primary Workflow |
| :--- | :--- | :--- | :--- |
| **Factory Admin** | `admin@kaimanam.com` | `admin123` | Order review, stock reservation, GST invoicing, dispatch, payments, credit notes. |
| **Production Supervisor** | `supervisor@kaimanam.com` | `super123` | Raw material purchase inward, BOM batch execution, variance tracking, costing. |
| **Salesman A** | `sales.a@kaimanam.com` | `sales123` | Mobile order entry for Retailer A (Tamil Nadu), offline queue sync, own-order history. |
| **Salesman B** | `sales.b@kaimanam.com` | `sales123` | Mobile order entry for Distributor B (Karnataka), live shortage warnings. |
| **Auditor & Accountant** | `accountant@kaimanam.com` | `account123` | GSTR-1/3B outward tax, purchase register, stock movement ledger, ageing, CSV/PDF export. |
| **Managing Director (Owner)**| `owner@kaimanam.com` | `owner123` | Executive KPI dashboard, batch cost per packet, pending vs. invoiced revenue. |

---

## 5. Requirements Traceability Matrix (Scope Checklist)

| Area | Requirement | Status | Verification Evidence |
| :--- | :--- | :---: | :--- |
| **Brand Identity** | Exact Tamil brand **கைமணம்** and tagline rendered across Home, Login, Navbar, and Invoices | **Implemented & Tested** | `src/app/layout.tsx`, `Navbar.tsx`, `InvoiceModal.tsx`, screenshots `00`, `00b`, `06b`. |
| **Salesman Mobile** | 390px mobile-optimized fast order entry with customer search and estimated totals | **Implemented & Tested** | `src/app/salesman/page.tsx`, screenshot `01_salesman_a_mobile_order_entry.png`. |
| **Salesman Mobile** | Offline order caching with localStorage and idempotency key synchronization | **Implemented & Tested** | Offline queue in `src/app/salesman/page.tsx`, `npm run test:regression`. |
| **Salesman Mobile** | Strict role-based isolation: salesman views only their own orders and customer sales | **Implemented & Tested** | PostgreSQL RLS policy on `sales_orders`, verified in SQL & UI tests. |
| **Factory Admin** | Incoming order list showing on-hand, reserved, and real-time shortage | **Implemented & Tested** | `src/app/admin/page.tsx`, screenshot `06_admin_orders_section.png`. |
| **Factory Admin** | Approval/Invoice blocked unless stock permits; `PENDING_STOCK` enforcement | **Implemented & Tested** | Database trigger in migration 9, screenshot `03_salesman_b_mobile_shortage.png`. |
| **Factory Admin** | Tamil Nadu intra-state CGST/SGST split vs. Karnataka inter-state IGST calculation | **Implemented & Tested** | `InvoiceModal.tsx`, Retailer A (CGST ₹450, SGST ₹450), Distributor B (₹300 IGST preview). |
| **Factory Admin** | Single-page A4 print-optimized GST invoice output | **Implemented & Tested** | Print stylesheet in `InvoiceModal.tsx`, verified via `verify_invoice_print.mjs`. |
| **Factory Admin** | Dispatch confirmation deducting inventory and locking order from modification | **Implemented & Tested** | `rpc_confirm_dispatch`, Murukku stock drops from 238 to 88 packets. |
| **Factory Admin** | Payment collection supporting Cash, UPI (with Demo QR), NEFT (UTR), and Cheque | **Implemented & Tested** | `PaymentModal.tsx`, screenshots `06c_admin_payment_modal_cheque.png`, `06d_admin_payment_modal_upi_qr.png`. |
| **Factory Admin** | Decoupled Credit Notes (financial adjustment) and Goods Returns (stock adjustment) | **Implemented & Tested** | `npm run test:credit-return` passes 100% cleanly without mutating benchmark state. |
| **Production** | Material purchase inward for valid raw materials and packaging (no finished goods) | **Implemented & Tested** | `rpc_record_purchase_entry`, screenshot `04_production_purchase_tab.png`. |
| **Production** | BOM Murukku batch entry with standard vs. actual quantities, damaged pouches, cartons | **Implemented & Tested** | `src/app/production/page.tsx`, screenshot `05_production_run_tab.png`. |
| **Production** | Yield variance (-6%) and Oil variance (+5%) threshold flagging | **Implemented & Tested** | Automated flags in UI & DB, verified in `npm run test:regression`. |
| **Production** | Batch costing absorption (direct labour ₹1,200 + power ₹600 = ₹5,810 / ~₹30.90 per pkt) | **Implemented & Tested** | Exact 581,000 paise batch cost, displayed as `₹30.90 / packet (approx)`. |
| **Accountant** | Outward GST Register (GSTR-1 / GSTR-3B format) excluding pending uninvoiced orders | **Implemented & Tested** | `src/app/accountant/page.tsx` Tab 1, screenshot `07_accountant_sales_register.png`. |
| **Accountant** | Inward Purchase Register with supplier GSTIN and taxable breakdown | **Implemented & Tested** | `src/app/accountant/page.tsx` Tab 2, screenshot `08_accountant_purchase_register.png`. |
| **Accountant** | Source-linked Stock Movement Ledger and Inventory Valuation Summary | **Implemented & Tested** | `view_stock_ledger_ist`, `src/app/accountant/page.tsx` Tab 3, screenshot `09`. |
| **Accountant** | Material consumption, wastage, and packaging reconciliation table | **Implemented & Tested** | `view_production_material_usage_ist`, Tab 4, screenshot `10`. |
| **Accountant** | Customer Receivables with aging buckets and Payment Collections register | **Implemented & Tested** | Tabs 5 & 6, screenshots `11_accountant_receivables_aging.png`, `12`. |
| **Accountant** | Export to CSV and standalone print-ready PDF on all financial reports | **Implemented & Tested** | `exportReportToCSV` and `exportReportToPDF` on all 6 accountant tabs. |
| **Owner Dashboard**| Executive cards separating Order Value (incl. pending), Invoiced Sales, and Cash | **Implemented & Tested** | `src/app/owner/page.tsx`, screenshot `13_owner_executive_dashboard.png`. |

---

## 6. Section 5 Core Benchmark Ground Truth

The benchmark sequence executes from a clean initial state:

```
Opening Flour: 100.0 kg | Opening Murukku: 50 packets
```

### Transaction Steps & Inventory Progression

| Step | Action | Item Changed | Quantity Delta | Resulting Balance | Financial Impact |
| :---: | :--- | :--- | :---: | :---: | :--- |
| **1** | **Inward Purchase** | Raw Flour | $+60.0\text{ kg}$ | **160.0 kg** | ₹2,700.00 inward (60 kg @ ₹45.00) |
| **2** | **BOM Production Run** | Raw Flour<br>Cooking Oil<br>Spice Mix<br>Printed Pouches<br>Cartons<br>Finished Murukku | $-40.0\text{ kg}$<br>$-10.5\text{ L}$<br>$-1.2\text{ kg}$<br>$-194\text{ pkts}$<br>$-9\text{ ctns}$<br>$+188\text{ pkts}$ | **120.0 kg**<br>**19.5 L**<br>**3.8 kg**<br>**306 pouches**<br>**21 cartons**<br>**238 packets** | Labour: ₹1,200.00<br>Gas/Power: ₹600.00<br>Batch Cost: **₹5,810.00**<br>Cost/Pkt: **~₹30.90**<br>Yield Var: **-6.00% (Flagged)**<br>Oil Var: **+5.00% (Flagged)** |
| **3** | **Retailer A Order** | Finished Murukku | $-150\text{ pkts}$ | **88 packets** | Invoiced: **₹7,875.00**<br>(Base ₹7,500 + CGST ₹450 + SGST ₹450 - Disc ₹525) |
| **4** | **Retailer A Payment** | Cash / Bank | — | — | Paid: **₹4,000.00**<br>Outstanding: **₹3,875.00** |
| **5** | **Distributor B Order** | Finished Murukku | $0\text{ (Blocked)}$ | **88 packets** | Order Qty: 120 pkts<br>Shortage: **32 packets**<br>Status: **PENDING_STOCK**<br>Invoice: **None ($0)**<br>IGST Preview: **₹300.00 (Unposted)** |

### Closing Verification Summary
- **Raw Flour:** 120.0 kg
- **Cooking Oil:** 19.5 L
- **Spice Mix:** 3.8 kg
- **Printed Pouches:** 306 units
- **Secondary Cartons:** 21 units
- **Finished Murukku:** 88 packets
- **Retailer A Receivables:** ₹3,875.00
- **Distributor B:** 0 invoice, 0 payment, 0 receivable, 32 shortage

---

## 7. Costing Methodology & FIFO Layering Notes
1. **Direct Overhead Absorption:**
   Labour (₹1,200.00) and Gas/Power (₹600.00) are absorbed directly into the production batch cost (581,000 paise total for 188 good packets = 3,090.42 paise/packet).
2. **FIFO Opening Stock Assumption:**
   The benchmark starts with 50 packets of finished Murukku in opening inventory. These are valued in the opening cost layer at ₹27.50/packet (137,500 paise total). When Retailer A orders 150 packets, FIFO layer consumption consumes the entire 50 opening packets first, and draws the remaining 100 packets from the new batch. The remaining 88 packets on hand retain an exact batch layer valuation of 271,957 paise (~₹30.90/packet approx).

---

## 8. Automated Test & Verification Commands

```bash
# 1. Full Core Benchmark Regression Test
npm run test:regression

# 2. Decoupled Credit Note & Physical Return Test
npm run test:credit-return

# 3. Print Layout Verification
node scripts/verify_invoice_print.mjs

# 4. Multi-Role Automated Screenshot Capture
node scripts/capture_screenshots.mjs

# 5. Type-Check and Production Next.js Build
npx tsc --noEmit
npm run build
```

---

## 9. Vercel & Supabase Cloud Deployment Guide

### A. Supabase Cloud Setup
1. Create a new Supabase project at [supabase.com](https://supabase.com).
2. Link your local project and push migrations:
   ```bash
   npx supabase login
   npx supabase link --project-ref your_project_ref
   npx supabase db push
   ```
3. Run `scripts/create_test_users.sql` in the Supabase SQL Editor to seed the auth users.

### B. Vercel Deployment
1. Connect your GitHub repository to Vercel.
2. In Project Settings $\rightarrow$ Environment Variables, configure:
   - `NEXT_PUBLIC_SUPABASE_URL`: `https://your-project-ref.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`: `your_supabase_anon_public_key`
3. Deploy! (Build command: `npm run build`, Output directory: `.next`).
4. **Security Check:** Note that no service-role key or database password is ever exposed in client code or `.env.example`.

---

## 10. Deliverables Directory Map
- **Source Code:** `src/app/` (Pages), `src/components/` (Modals & Navigation), `src/lib/` (Supabase client & business logic).
- **Database Migrations:** `supabase/migrations/20240401000001_initial_schema.sql` through `20240401000010_payment_and_costing_fixes.sql`.
- **System Documentation:**
  - Architecture & ER Diagrams: [`docs/DESIGN_NOTE.md`](file:///c:/Users/krish/OneDrive/Desktop/INTERNSHIP%20PROJECT/docs/DESIGN_NOTE.md)
  - Video Presentation Script (< 8 min): [`docs/DEMO_SCRIPT.md`](file:///c:/Users/krish/OneDrive/Desktop/INTERNSHIP%20PROJECT/docs/DEMO_SCRIPT.md)
  - Visual Evidence: `screenshots/00_home_page.png` through `13_owner_executive_dashboard.png`.
