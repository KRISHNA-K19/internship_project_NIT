# DESIGN NOTE: Order-to-Audit Snack Manufacturing System
**Brand:** கைமணம் (*Kaimanam Foods*)  
**Tagline:** கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!  
**Domain:** South Indian Snack Manufacturing & Distribution (Murukku & Traditional Snacks)  
**Engineering Stack:** Next.js 14 App Router, PostgreSQL 15 (Supabase), Row-Level Security (RLS), Tailwind CSS  

---

## 1. Executive Architecture & Core Philosophy
The **கைமணம்** Order-to-Audit platform enforces an end-to-end immutable audit trail for food manufacturing. Every operational event—raw material purchase, production batch, stock allocation, dispatch, taxation, payment, credit note, and physical return—is governed at the **database RPC layer**. The UI acts as a responsive, role-tailored presentation layer that cannot bypass business constraints.

```mermaid
erDiagram
    inventory_items ||--o{ inventory_cost_layers : "tracks FIFO batches"
    inventory_items ||--o{ inventory_ledger : "immutable movement"
    production_runs ||--o{ production_run_materials : "consumes standard & actual"
    production_runs ||--o{ production_run_outputs : "yields good & damaged"
    production_runs ||--o{ inventory_cost_layers : "creates finished layer"
    sales_orders ||--o{ sales_order_lines : "contains"
    sales_orders ||--o| sales_invoices : "generates upon dispatch"
    sales_invoices ||--o{ sales_payments : "reconciles collections"
    sales_invoices ||--o{ credit_notes : "adjusts tax / AR"
    sales_invoices ||--o{ goods_return_receipts : "records physical return"
    sales_orders ||--o{ document_audit_logs : "tamper-evident audit"
```

---

## 2. Integer Paisa Financial & Stock Valuation Precision
To prevent IEEE-754 floating-point inaccuracies, **all monetary values are stored as 64-bit integer paise** (`₹1.00 = 100 paise`).

### A. GST Engine & Tax Determination
- **Intra-State (Tamil Nadu $\rightarrow$ Tamil Nadu):** Split equally into CGST 6% and SGST 6%.
  $$\text{CGST} = \left\lfloor \frac{\text{Taxable Base} \times 600}{10000} \right\rceil, \quad \text{SGST} = \left\lfloor \frac{\text{Taxable Base} \times 600}{10000} \right\rceil$$
- **Inter-State (Tamil Nadu $\rightarrow$ Karnataka / Other States):** Unified IGST 12%.
  $$\text{IGST} = \left\lfloor \frac{\text{Taxable Base} \times 1200}{10000} \right\rceil$$
- **Benchmark Proof:** Retailer A (TN) 150 pkts @ ₹50.00 $\rightarrow$ Base ₹7,500.00 (750,000 paise). CGST 6% = ₹450.00, SGST 6% = ₹450.00 (discount ₹525.00 applied net ₹7,875.00).

### B. FIFO Layering & Direct Overhead Cost Absorption
- **Materials:** Issued from `inventory_cost_layers` using strict First-In, First-Out order.
- **Overhead Absorption:** Labour and direct power/gas are absorbed directly into the batch cost without unallocated suspense accounts:
  $$\text{Batch Cost (paise)} = \sum \text{Raw Material Actual Cost} + \sum \text{Packaging Actual Cost} + \text{Labour Paisa} + \text{Gas/Power Paisa}$$
  $$\text{Finished Goods Unit Cost} = \frac{\text{Total Batch Cost}}{\text{Good Units Produced}}$$
- **Opening Murukku Layer:** The 50 opening packets in stock are initialized with a baseline valuation layer (137,500 paise, ₹27.50/pkt). In the benchmark flow, Retailer A's 150-packet order consumes all 50 opening packets first, followed by 100 packets from the freshly produced 188-packet batch (produced at ₹30.9042.../pkt). The remaining 88 packets on hand retain an exact layer valuation of 271,957 paise (~₹30.90/pkt approx).

---

## 3. Production BOM & Tolerance Engine
Standard BOM per 200 Murukku Packets (170g):
- **Raw Flour:** 40.0 kg | **Cooking Oil:** 10.0 L | **Spice Mix:** 1.2 kg
- **Primary Packaging:** 200 printed pouches | **Secondary Packaging:** 10 corrugated cartons (20 pkts/carton)

**Tolerance & Variance Flags:**
1. **Yield Variance:** $\text{Tolerance} = \pm 3\%$.  
   Benchmark: 188 good packets produced vs. 200 standard = **$-6.00\%$ (FLAGGED: Yield Shortage)**.
2. **Oil Consumption Variance:** $\text{Tolerance} = \pm 2\%$.  
   Benchmark: 10.5 L consumed vs. 10.0 L standard = **$+5.00\%$ (FLAGGED: High Absorption)**.
3. **Flour & Spice:** 40.0 kg and 1.2 kg consumed = $0.00\%$ variance (Normal).

---

## 4. State Machine & Inventory Integrity Guardrails

### A. Order Allocation & Reservation (`rpc_confirm_and_reserve_order`)
1. Atomically calculates $\text{Available Stock} = \text{Current Stock} - \text{Reserved Stock}$.
2. If $\text{Available Stock} \ge \text{Order Quantity}$, status moves to `RESERVED`.
3. If $\text{Available Stock} < \text{Order Quantity}$, status is strictly locked to `PENDING_STOCK` and `shortage_quantity` is recorded.
4. **Guardrail:** Any attempt to approve, invoice, or dispatch a `PENDING_STOCK` order is blocked at the PostgreSQL trigger level (`P0001: Cannot invoice order with shortage`).

### B. Payment Recording Guardrail (`rpc_record_payment`)
- Enforces payment allocation exclusively to posted `sales_invoices`.
- Uninvoiced or pending orders are strictly barred from payment entry.
- Multi-mode support: Cash (no UTR), UPI (optional ref & non-blocking decorative QR), NEFT (UTR required), Cheque (cheque number, bank name, date, clearance tracking).

### C. Credit Notes vs. Physical Return Decoupling
- **Credit Note (`rpc_issue_credit_note`):** Reverses receivables and tax liability; **zero impact on physical stock**.
- **Goods Return Receipt (`rpc_record_goods_return`):** Re-inwards physical inventory **only after inspection**. Resalable goods increment stock with audit trail; damaged/leaked pouches are routed to scrap without restoring inventory.

---

## 5. "சுழல்" (Suzhal - The Spiral Thread) Visual Identity & Interface System

### A. Rationale & Core Motif
A Murukku is formed from one continuous strand of dough pressed through a mould into a concentric coil. Operational traceability is also **one continuous strand** connecting raw flour to batch run, packaged pouch, tax invoice, payment collection, and audit reporting.

The "சுழல்" direction manifests this reality through a continuous gold thread (`#D9A21B`) linking production batches to warehouse movements and accounting ledgers.

### B. Brand Identity
- **Exact Tamil Brand Name:** **கைமணம்**
- **Exact Tamil Tagline:** **கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!**
- **Logo Wordmark:** Rendered in `Anek Tamil` ExtraBold in Neeli Indigo (`#23386B`). The pulli (dot) on the final letter 'ம்' is rendered as a 3-turn Murukku Gold (`#D9A21B`) coil (degrading to a solid dot below 24px). A single gold hairline thread extends beneath the mark.
- **Tagline Placement:** Displayed on Landing, Login, and Invoice print footer. Kept out of operational table headers and audit registers to prioritize factory throughput.

### C. Color Tokens & Semantic Distinction
| Token | Hex Value | Usage & Meaning |
| :--- | :--- | :--- |
| **Neeli Indigo** | `#23386B` | Brand identity, primary interactive buttons, table headers, and navigation active states. |
| **Murukku Gold** | `#D9A21B` | Continuous trace thread, timeline connectors, and accent highlights (**never used for body text**). |
| **Flour** | `#F6F4EF` | App background with subtle 3–4% opacity concentric coil watermark. Tables and forms rest on clean `#FFFFFF` cards. |
| **Ink** | `#1B1F2A` | Primary typography, headers, and dense financial numerical values. |
| **Muted Slate** | `#4A5163` | Secondary labels, audit timestamps, and column headers. |
| **Shortage** | `#C2362B` | **Warehouse stock fact:** Square-notched border with icon + text (`Short by 32 pkts`). Never color alone. |
| **Variance** | `#7A3E94` | **Factory production recipe fact:** Plum diamond chip `◆` with direction arrow (`◆ ▲ +5.0% Oil`, `◆ ▼ -6.0% Yield`). |

### D. Component Specifications
1. **Journey Strip:** A 4-stage horizontal pipeline (`மூலப்பொருள்` $\rightarrow$ `உற்பத்தி` $\rightarrow$ `பாக்கெட்` $\rightarrow$ `அனுப்புதல்`) joined by an uninterrupted gold thread showing end-to-end traceability.
2. **Auditor Trace Thread Drawer:** A slide-over provenance drawer in the Accountant view linking any tax invoice through its underlying FIFO inventory cost layers, batch production run, and raw material purchase invoice along a continuous vertical gold thread.
3. **Admin Stock Mini-Ledger:** Transparently reconciles the apparent arithmetic gap:
   - `Opening Inventory Balance: +50 pkts` (Initial layer @ ₹27.50)
   - `BOM Production Batch Run: +188 pkts` (Good output from RUN-2024-0001)
   - `Retailer A Dispatch: -150 pkts` (Consumed 50 opening + 100 batch via FIFO)
   - `Distributor B Attempt: 0 pkts (Blocked)` (Shortage 32 pkts $\rightarrow$ PENDING_STOCK)
   - `Available on Hand: 88 pkts` ($50 + 188 - 150 = 88$).
4. **Salesman Mobile (360x800):** 48px touch steppers, inline shortage alert, local offline queue with auto-sync, 56px sticky bottom bar, and Sunlight Mode high-contrast toggle.
5. **Production (Tablet Landscape):** Standard vs. Actual BOM consumption table with 56px steppers, gold thread down left rail, plum diamond variance chips, and review summary sheet before single confirm.
6. **Confirmation Stamp Animation:** Tactile confirmation thud stamp (`[ஒப்புதல் / APPROVED]`, `[பெறப்பட்டது / RECEIVED]`) scaling `1.08 -> 1.0` over 180ms. Disabled when `prefers-reduced-motion` is active.
