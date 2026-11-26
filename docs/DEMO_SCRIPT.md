# DEMO VIDEO SCRIPT: Order-to-Audit Snack Manufacturing System
**Brand:** கைமணம் (*Kaimanam Foods*)  
**Tagline:** கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!  
**Target Duration:** 7 minutes 30 seconds (Strictly < 8 minutes)  
**Target Roles Covered:** Salesman (Mobile), Production Supervisor (Tablet), Factory Admin (Desktop), Auditor & Accountant (Desktop), Managing Director (Desktop).

---

### [00:00 - 01:00] Scene 1: Introduction & Brand Showcase
* **Visual:** Browser showing Desktop Home Page (`http://localhost:3000`).
* **Speaker:**  
  "Welcome to the demonstration of **கைமணம்** (*Kaimanam Foods*), an end-to-end Order-to-Audit manufacturing and distribution system engineered specifically for South Indian snack manufacturers. Our motto: *'கிராமத்து மணம், பாட்டியின் கைப்பக்குவம், அன்பும் மொறுமொறுப்பும்!'*  
  Notice our **'சுழல்' (Suzhal)** visual identity: authentic Tamil typography in Neeli Indigo (`#23386B`), the warm flour canvas (`#F6F4EF`), and the continuous Murukku Gold (`#D9A21B`) traceability thread that links every operational stage. The 4-node Journey Strip on our home page illustrates the single unbroken strand connecting raw ingredients to batch production, packaging, and dispatch. The system connects five distinct factory personas directly to PostgreSQL with immutable ledger accounting and integer-paisa financial precision. Let's start from our pristine benchmark state."

---

### [01:00 - 02:30] Scene 2: Production Supervisor on Tablet (Purchase & BOM Run)
* **Visual:** Chrome DevTools toggled to iPad / Tablet Viewport (768x1024), logged in as **Production Supervisor**.
* **Speaker:**  
  "In a South Indian snack factory, operations begin on the shop floor. Our supervisor uses a tablet-friendly interface.  
  1. **Purchase Entry:** We select Flour, vendor *Sri Meenakshi Agro*, and record a purchase of 60 kg at ₹45.00/kg. Stock increments immediately from 100 kg to 160 kg.  
  2. **BOM Murukku Production Run:** We launch a 200-packet Murukku batch. The standard recipe calls for 40 kg flour, 10 L oil, 1.2 kg spice, 200 pouches, and 10 cartons. On the floor today, actual usage was 40 kg flour, 10.5 L oil, and 1.2 kg spice. The batch yielded 188 good packets, 6 damaged pouches, and 9 cartons used, with ₹1,200 labour and ₹600 power.  
  When we submit, the system automatically computes:
  - **Yield Variance:** $-6.00\%$ (flagged red, as it breaches our $\pm3\%$ threshold).
  - **Oil Consumption Variance:** $+5.00\%$ (flagged red, breaching our $\pm2\%$ tolerance).
  - **Total Batch Cost:** Exactly ₹5,810.00 (581,000 paise), displaying an approximate unit cost of ₹30.90 per packet.  
  Flour drops to 120 kg, oil to 19.5 L, spice to 3.8 kg, pouches to 306, and finished Murukku rises to 238 packets."

---

### [02:30 - 04:00] Scene 3: Salesman A (Mobile) & Factory Admin Dispatch
* **Visual:** Mobile Viewport (390x844) as **Salesman A**, then switch to Desktop (1280x850) as **Factory Admin**.
* **Speaker:**  
  "Now, let's step into the field with **Salesman A** on a 390px mobile device.  
  Salesman A selects *Retailer A* in Madurai (Tamil Nadu), adds 150 packets of Murukku at ₹50.00/packet, and submits. Offline caching and idempotency keys ensure zero duplicate orders.  
  Switching to the **Factory Admin Desktop**:
  - The admin inspects the order: 238 packets on hand, 150 needed. Stock is reserved.
  - The admin clicks **Approve & Generate Invoice**. A compliant GST invoice is created with Tamil Nadu intra-state split: CGST 6% (₹450) and SGST 6% (₹450), total ₹7,875.00.
  - Clicking **View / Print** reveals a clean single-page A4 printable invoice stamped with the brand **கைமணம்** and full Tamil tagline.
  - The admin confirms dispatch: finished Murukku drops from 238 to exactly 88 packets."

---

### [04:00 - 05:00] Scene 4: Factory Admin Payment Collection
* **Visual:** Admin Desktop invoice actions list $\rightarrow$ **Record Payment** modal.
* **Speaker:**  
  "Next, Retailer A pays an advance of ₹4,000.00.  
  The admin opens the payment dialog. Notice the multi-mode flexibility:
  - Cash requires no UTR.
  - Cheque prompts for Cheque Number, Bank Name, and Clearance Status.
  - UPI displays our decorative placeholder labeled *'Demo QR — not scannable.'* with non-blocking confirmation.
  We record the ₹4,000.00 collection. The invoice ledger immediately updates: Total ₹7,875.00, Paid ₹4,000.00, and Balance Outstanding exactly ₹3,875.00."

---

### [05:00 - 06:15] Scene 5: Salesman B Shortage & `PENDING_STOCK` Guardrail
* **Visual:** Mobile Viewport as **Salesman B**, then switch to **Factory Admin**.
* **Speaker:**  
  "Now, **Salesman B** visits *Distributor B* in Bengaluru (Karnataka) and books 120 packets.  
  Remember, only 88 packets remain in factory stock!  
  The system immediately catches the shortage:
  - Status is locked to **`PENDING_STOCK`**.
  - Shortage badge prominently displays: **Shortage: 32 Packets**.
  - For inter-state tax planning, an estimated **₹300.00 IGST preview** is calculated.
  - **Crucial Integrity Check:** The Admin cannot invoice this order, cannot dispatch it, cannot collect payment, and zero receivables or tax entries hit the general ledger. The database RPC strictly enforces this rule."

---

### [06:15 - 07:05] Scene 6: Auditor & Accountant Financial Verification
* **Visual:** Desktop logged in as **Auditor & Accountant**.
* **Speaker:**  
  "Let's review the books as the **Auditor & Accountant**:
  - **Tab 1: Outward GST & Sales Register:** GSTR-1 and GSTR-3B cards show B2B taxable turnover ₹7,500.00, CGST ₹450, SGST ₹450. Distributor B's pending ₹6,300 is correctly excluded. We can export this report to CSV or print-ready PDF with one click.
  - **Tab 2: Purchase Register:** Shows the 60 kg flour inward entry with supplier GSTIN and ₹2,700 total.
  - **Tab 3: Stock Movement Ledger:** A source-linked running balance of every inward, production issue, and dispatch.
  - **Tab 4: Production Yield & Costing:** Captures the 188-packet run with $-6\%$ yield and $+5\%$ oil variances.
  - **Tab 5 & 6: Receivables & Collections:** Retailer A outstanding ₹3,875.00 with ageing analysis and the ₹4,000.00 collection record."

---

### [07:05 - 07:30] Scene 7: Managing Director Dashboard & Wrap-Up
* **Visual:** Desktop logged in as **Managing Director**.
* **Speaker:**  
  "Finally, the **Managing Director Dashboard** brings executive clarity:
  - *Order Value (including pending):* ₹14,175.00 (Retailer A ₹7,875 + Distributor B ₹6,300).
  - *Invoiced Sales:* Exactly ₹7,875.00.
  - *Collected Cash:* ₹4,000.00.
  - *Accounts Receivable:* ₹3,875.00.
  - *Live Inventory & Batch Cost:* Murukku 88 pkts, Flour 120 kg, Oil 19.5 L, Spice 3.8 kg, with cost per packet displayed as ~₹30.90.  
  Every figure aligns 100% with our Section 5 specification. Thank you!"
