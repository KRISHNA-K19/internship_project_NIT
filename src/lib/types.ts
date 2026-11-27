export type AppRole = 'admin' | 'salesman' | 'production' | 'accountant' | 'owner';

export type UnitType = 'KG' | 'GRAM' | 'LITRE' | 'PIECE' | 'PACKET' | 'CARTON';

export type OrderStatus = 'SUBMITTED' | 'APPROVED' | 'PENDING_STOCK' | 'DISPATCHED' | 'CANCELLED';

export type InvoiceStatus = 'POSTED' | 'CANCELLED' | 'CREDITED';

export type PaymentMode = 'NEFT' | 'RTGS' | 'UPI' | 'CHEQUE' | 'CASH';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  role: AppRole;
  phone?: string;
  is_active: boolean;
}

export interface Item {
  id: string;
  code: string;
  name: string;
  category: 'RAW_MATERIAL' | 'PACKAGING' | 'FINISHED_GOOD';
  canonical_unit: UnitType;
  hsn_code: string;
  gst_rate_percent: number;
  selling_price_paisa: number | null;
  reorder_level?: number;
}

export interface Customer {
  id: string;
  name: string;
  customer_type: 'RETAILER' | 'DISTRIBUTOR';
  gstin: string;
  state_code: string;
  address: string;
  phone: string;
}

export interface Vendor {
  id: string;
  name: string;
  gstin: string;
  state_code: string;
  phone: string;
}

export interface BillOfMaterials {
  id: string;
  finished_good_id: string;
  batch_name: string;
  expected_output_qty: number;
  expected_output_unit: UnitType;
  tolerance_percent: number;
  items?: BomItem[];
}

export interface BomItem {
  id: string;
  bom_id: string;
  component_item_id: string;
  standard_qty: number;
  unit: UnitType;
  item_name?: string;
  item_code?: string;
}

export interface SalesOrder {
  id: string;
  order_no: string;
  customer_id: string;
  salesman_id: string;
  order_date: string;
  status: OrderStatus;
  shortage_qty: number;
  shortage_quantity?: number;
  total_taxable_paisa?: number;
  total_tax_paisa?: number;
  taxable_amount_paisa?: number;
  tax_amount_paisa?: number;
  grand_total_paisa: number;
  notes?: string;
  idempotency_key: string;
  created_at: string;
  customer?: Customer;
  salesman?: UserProfile;
  items?: SalesOrderItem[];
}

export interface SalesOrderItem {
  id: string;
  sales_order_id: string;
  item_id: string;
  quantity: number;
  unit: UnitType;
  unit_price_paisa: number;
  subtotal_paisa: number;
  item?: Item;
}

export interface SalesInvoice {
  id: string;
  invoice_no: string;
  order_id: string;
  sales_order_id?: string;
  customer_id: string;
  invoice_date: string;
  taxable_amount_paisa: number;
  cgst_rate_percent: number;
  cgst_amount_paisa: number;
  sgst_rate_percent: number;
  sgst_amount_paisa: number;
  igst_rate_percent: number;
  igst_amount_paisa: number;
  total_tax_paisa: number;
  total_amount_paisa: number;
  status: InvoiceStatus;
  dispatched_at: string | null;
  customer?: Customer;
  items?: SalesInvoiceItem[];
  payments?: SalesPayment[];
  credit_notes?: CreditNote[];
}

export interface SalesInvoiceItem {
  id: string;
  sales_invoice_id: string;
  item_id: string;
  hsn_code?: string;
  quantity: number;
  unit: UnitType;
  unit_price_paisa: number;
  taxable_amount_paisa: number;
  cgst_rate_percent: number;
  cgst_amount_paisa: number;
  sgst_rate_percent: number;
  sgst_amount_paisa: number;
  igst_rate_percent: number;
  igst_amount_paisa: number;
  total_amount_paisa: number;
  item?: Item;
}

export interface SalesPayment {
  id: string;
  customer_id: string;
  invoice_id: string | null;
  payment_date: string;
  amount_paisa: number;
  payment_mode: PaymentMode;
  reference_no: string;
  bank_name?: string;
  cheque_no?: string;
  cheque_date?: string;
  clearing_status?: string;
  created_at: string;
}

export interface CreditNote {
  id: string;
  credit_note_no: string;
  sales_invoice_id: string;
  customer_id: string;
  credit_note_date: string;
  reason: string;
  taxable_amount_paisa: number;
  cgst_amount_paisa: number;
  sgst_amount_paisa: number;
  igst_amount_paisa: number;
  total_amount_paisa: number;
  created_at: string;
  items?: CreditNoteItem[];
}

export interface CreditNoteItem {
  id: string;
  credit_note_id: string;
  sales_invoice_item_id: string;
  item_id: string;
  quantity: number;
  unit: UnitType;
  unit_price_paisa: number;
  taxable_amount_paisa: number;
  total_amount_paisa: number;
}

export interface StockSummaryRow {
  item_id: string;
  item_code: string;
  item_name: string;
  category: string;
  canonical_unit: UnitType;
  on_hand_qty: number;
  reserved_qty: number;
  available_qty: number;
  total_valuation_paisa: number;
  effective_unit_cost_paisa: number;
  reorder_level?: number;
}
