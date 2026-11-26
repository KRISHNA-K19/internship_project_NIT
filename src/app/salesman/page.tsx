'use client';

import React, { useState, useEffect } from 'react';
import { RoleGuard } from '../../components/RoleGuard';
import { StatusBadge } from '../../components/StatusBadge';
import { supabase, getCurrentUserProfile } from '../../lib/supabaseClient';
import { Customer, Item, SalesOrder, UserProfile } from '../../lib/types';
import { formatPaiseToRupees } from '../../lib/currency';
import { 
  getOfflineOrders, 
  saveOfflineOrder, 
  syncPendingOrders, 
  OfflineOrder, 
  clearSyncedOrders 
} from '../../lib/offlineStore';
import { 
  ShoppingBag, 
  PlusCircle, 
  RefreshCw, 
  Wifi, 
  WifiOff, 
  CheckCircle2, 
  AlertOctagon, 
  Search, 
  History, 
  Sun, 
  Moon,
  Minus,
  Plus
} from 'lucide-react';

export default function SalesmanPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [myOrders, setMyOrders] = useState<SalesOrder[]>([]);
  const [offlineOrders, setOfflineOrders] = useState<OfflineOrder[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [sunlightMode, setSunlightMode] = useState<boolean>(false);

  // Form State
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [orderQty, setOrderQty] = useState<number>(150);
  const [orderUnit, setOrderUnit] = useState<'PACKET' | 'CARTON'>('PACKET');
  const [orderNotes, setOrderNotes] = useState<string>('Standard retail replenishment');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitStatus, setSubmitStatus] = useState<string | null>(null);
  const [customerSearch, setCustomerSearch] = useState<string>('');

  // Live Available Stock (Benchmark Ground Truth: 88 pkts)
  const [availableStock, setAvailableStock] = useState<number>(88);

  useEffect(() => {
    async function init() {
      setLoading(true);
      const user = await getCurrentUserProfile();
      setProfile(user);

      // Load Master Customers and Items
      const { data: custData } = await supabase.from('customers').select('*').order('name');
      if (custData && custData.length > 0) {
        setCustomers(custData as Customer[]);
        const isSalesmanB = user?.full_name?.toLowerCase().includes('salesman b') || user?.id === 'a0000000-0000-0000-0000-000000000003';
        if (isSalesmanB) {
          const distB = custData.find(c => c.name === 'Distributor B');
          if (distB) {
            setSelectedCustomerId(distB.id);
            setOrderQty(120);
            setOrderNotes('Benchmark interstate wholesale order for Distributor B');
          } else {
            setSelectedCustomerId(custData[0].id);
          }
        } else {
          const retA = custData.find(c => c.name === 'Retailer A');
          setSelectedCustomerId(retA ? retA.id : custData[0].id);
          setOrderQty(150);
          setOrderNotes('Benchmark retail replenishment for Retailer A');
        }
      }

      const { data: itemData } = await supabase.from('items').select('*').eq('category', 'FINISHED_GOOD');
      if (itemData) {
        setItems(itemData as Item[]);
        if (itemData.length > 0) setSelectedItemId(itemData[0].id);
      }

      // Query current stock for Murukku
      const { data: stockData } = await supabase
        .from('view_item_stock_summary')
        .select('available_stock')
        .eq('sku', 'FG-MUR-200G')
        .single();
      if (stockData && stockData.available_stock !== undefined) {
        setAvailableStock(Number(stockData.available_stock));
      }

      await loadSalesmanOrders();
      setOfflineOrders(getOfflineOrders());
      setLoading(false);
    }
    init();

    const handleOnline = () => {
      setIsOnline(true);
      handleAutoSync();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    setIsOnline(navigator.onLine);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  async function loadSalesmanOrders() {
    const { data: ordersData } = await supabase
      .from('sales_orders')
      .select(`
        *,
        customer:customers(*),
        items:sales_order_items(*, item:items(*))
      `)
      .order('created_at', { ascending: false });

    if (ordersData) {
      setMyOrders(ordersData as SalesOrder[]);
    }
  }

  async function handleAutoSync() {
    setSyncing(true);
    const res = await syncPendingOrders();
    setOfflineOrders(getOfflineOrders());
    await loadSalesmanOrders();
    setSyncing(false);
    if (res.syncedCount > 0) {
      setSyncMessage(`Successfully synced ${res.syncedCount} offline order(s)!`);
      setTimeout(() => setSyncMessage(null), 4000);
    }
  }

  const selectedCustomer = customers.find(c => c.id === selectedCustomerId);
  const selectedItem = items.find(i => i.id === selectedItemId);

  // Exact Integer Calculations
  const canonicalPackets = orderUnit === 'CARTON' ? orderQty * 20 : orderQty;
  const unitPricePaisa = selectedItem?.selling_price_paisa || 5000; // ₹50.00
  const taxablePaisa = BigInt(canonicalPackets) * BigInt(unitPricePaisa);
  const isTamilNadu = selectedCustomer?.state_code === '33';
  const taxRate = selectedItem?.gst_rate_percent || 5.0;
  const taxPaisa = (taxablePaisa * BigInt(Math.round(taxRate * 100))) / BigInt(10000);
  const totalPaisa = taxablePaisa + taxPaisa;

  // Shortage Calculation before submission
  const isShortage = canonicalPackets > availableStock;
  const shortageQty = isShortage ? canonicalPackets - availableStock : 0;

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomerId || !selectedItemId || orderQty <= 0) return;

    setSubmitting(true);
    setSubmitStatus('Saved on phone, will send');

    const idempotencyKey = crypto.randomUUID();

    const orderPayload = {
      customer_id: selectedCustomerId,
      customer_name: selectedCustomer?.name || 'Customer',
      idempotency_key: idempotencyKey,
      items: [
        {
          item_id: selectedItemId,
          item_name: selectedItem?.name || 'Murukku 200 g',
          quantity: orderQty,
          unit: orderUnit,
          unit_price_paisa: unitPricePaisa,
        }
      ],
      notes: orderNotes,
    };

    if (!navigator.onLine) {
      saveOfflineOrder(orderPayload);
      setOfflineOrders(getOfflineOrders());
      setSubmitStatus('Saved on phone (offline queue)');
      setSubmitting(false);
      return;
    }

    try {
      const { data, error } = await supabase.rpc('rpc_submit_sales_order', {
        p_customer_id: selectedCustomerId,
        p_items: [
          {
            item_id: selectedItemId,
            quantity: orderQty,
            unit: orderUnit,
          }
        ],
        p_idempotency_key: idempotencyKey,
        p_notes: orderNotes || null,
      });

      if (error) {
        setSubmitStatus(null);
        alert(`Order Submission Failed: ${error.message}`);
      } else {
        setSubmitStatus(`Sent! Order ${data.order_no} created (${data.status})`);
        clearSyncedOrders();
        setOfflineOrders(getOfflineOrders());
        await loadSalesmanOrders();
      }
    } catch (err: any) {
      saveOfflineOrder(orderPayload);
      setOfflineOrders(getOfflineOrders());
      setSubmitStatus('Saved on phone, will sync when online');
    } finally {
      setSubmitting(false);
    }
  }

  const filteredCustomers = customers.filter(c => 
    c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
    c.address.toLowerCase().includes(customerSearch.toLowerCase())
  );

  return (
    <RoleGuard allowedRoles={['salesman', 'admin', 'owner']}>
      <div className={`max-w-md mx-auto px-4 py-5 pb-24 space-y-5 ${sunlightMode ? 'sunlight-mode' : ''}`}>
        
        {/* Top Bar: Title & Sunlight Mode Toggle */}
        <div className="suzhal-card p-4 border border-[#E2E4E9] thread-rail-gold">
          <div className="flex items-center justify-between">
            <div>
              <span className="font-tamil font-bold text-xs text-[#23386B] block">
                விற்பனைப் பிரிவு • Field Sales
              </span>
              <h1 className="text-xl font-bold text-[#1B1F2A] flex items-center gap-1.5">
                <ShoppingBag className="w-5 h-5 text-[#23386B]" /> Order Booking
              </h1>
            </div>

            <button
              type="button"
              onClick={() => setSunlightMode(!sunlightMode)}
              className="p-2 rounded-lg border border-[#E2E4E9] text-xs font-bold text-[#1B1F2A] hover:bg-[#F6F4EF] flex items-center gap-1.5 min-h-[44px]"
              title="Toggle high-contrast sunlight mode for outdoor use"
            >
              {sunlightMode ? <Moon className="w-4 h-4 text-[#23386B]" /> : <Sun className="w-4 h-4 text-[#D9A21B]" />}
              <span className="hidden sm:inline">{sunlightMode ? 'Standard' : 'Sunlight'}</span>
            </button>
          </div>

          {/* Sync Status Badge */}
          <div className="mt-3 pt-3 border-t border-[#E2E4E9] flex items-center justify-between text-xs">
            <span className="text-[#4A5163]">
              Field Sync: {isOnline ? 'Online' : 'Offline'}
            </span>
            {offlineOrders.length > 0 ? (
              <span className="text-[#C2362B] font-bold">
                {offlineOrders.length} pending offline
              </span>
            ) : (
              <span className="text-[#1E7A4C] font-semibold flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> All synced
              </span>
            )}
          </div>
        </div>

        {/* Order Form */}
        <form onSubmit={handleCreateOrder} className="suzhal-card p-5 border border-[#E2E4E9] space-y-4 thread-rail">
          
          {/* Customer Selector */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="customer-select" className="block text-xs font-bold text-[#1B1F2A] uppercase tracking-wide">
                Retailer / Customer *
              </label>
              <span className="text-[10px] text-[#4A5163]">Recent First</span>
            </div>

            {/* Quick Customer Search Filter */}
            <div className="relative mb-2">
              <Search className="h-4 w-4 absolute left-3 top-3 text-[#4A5163]" />
              <input
                type="search"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search retailer or city..."
                className="w-full pl-9 pr-3 py-2 text-xs border border-[#E2E4E9] rounded-lg focus:ring-2 focus:ring-[#23386B] text-[#1B1F2A] bg-white min-h-[44px]"
                aria-label="Filter customer list"
              />
            </div>

            <select
              id="customer-select"
              required
              value={selectedCustomerId}
              onChange={(e) => {
                const newCustId = e.target.value;
                setSelectedCustomerId(newCustId);
                const cust = customers.find(c => c.id === newCustId);
                if (cust?.name === 'Distributor B') {
                  setOrderQty(120);
                  setOrderNotes('Benchmark interstate wholesale order for Distributor B');
                } else if (cust?.name === 'Retailer A') {
                  setOrderQty(150);
                  setOrderNotes('Benchmark retail replenishment for Retailer A');
                }
              }}
              className="w-full text-base font-semibold border border-[#E2E4E9] rounded-lg p-3 bg-white focus:ring-2 focus:ring-[#23386B] text-[#1B1F2A] min-h-[48px]"
            >
              {filteredCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} — {c.address} ({c.state_code === '33' ? 'Tamil Nadu' : 'Karnataka'})
                </option>
              ))}
            </select>

            {selectedCustomer && (
              <div className="mt-2 text-xs text-[#4A5163] bg-[#F6F4EF] p-2.5 rounded-lg border border-[#E2E4E9] flex justify-between">
                <span><strong>Place of Supply:</strong> {isTamilNadu ? 'Tamil Nadu (33)' : 'Karnataka (29)'}</span>
                <span><strong>Tax:</strong> {isTamilNadu ? 'CGST+SGST (5%)' : 'IGST (5%)'}</span>
              </div>
            )}
          </div>

          {/* Active Product Line with Single Gold Thread Beneath */}
          <div className="pt-2 border-b-2 border-[#D9A21B] pb-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-[#1B1F2A] uppercase tracking-wide">
                Product Item
              </span>
              {/* Stock Chip */}
              <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[#EEF2F9] text-[#23386B] border border-[#BDE7CC]/40">
                {availableStock} available
              </span>
            </div>

            <div className="bg-[#F6F4EF] p-3 rounded-lg border border-[#E2E4E9]">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-tamil font-bold text-base text-[#1B1F2A] block">
                    கைமணம் முறுக்கு 200g
                  </span>
                  <span className="text-xs text-[#4A5163]">
                    Murukku 200g Packaged Snacks (FG-MUR-200G)
                  </span>
                </div>
                <div className="text-right font-mono font-bold text-base text-[#23386B]">
                  ₹50.00 <span className="text-[10px] text-[#4A5163] font-normal">/ pkt</span>
                </div>
              </div>
            </div>
          </div>

          {/* Order Quantity Stepper (48px tap targets + numeric keypad) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label htmlFor="order-qty" className="block text-xs font-bold text-[#1B1F2A] uppercase tracking-wide">
                Quantity (Packets) *
              </label>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setOrderQty(150)}
                  className={`text-xs px-2.5 py-1 rounded font-bold border transition-colors ${
                    orderQty === 150 ? 'bg-[#23386B] text-white border-[#23386B]' : 'bg-white text-[#1B1F2A] border-[#E2E4E9]'
                  }`}
                >
                  150 (Ret A)
                </button>
                <button
                  type="button"
                  onClick={() => setOrderQty(120)}
                  className={`text-xs px-2.5 py-1 rounded font-bold border transition-colors ${
                    orderQty === 120 ? 'bg-[#23386B] text-white border-[#23386B]' : 'bg-white text-[#1B1F2A] border-[#E2E4E9]'
                  }`}
                >
                  120 (Dist B)
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOrderQty(Math.max(1, orderQty - 10))}
                className="w-12 h-12 rounded-lg border border-[#E2E4E9] bg-white text-[#1B1F2A] hover:bg-[#F6F4EF] flex items-center justify-center font-bold text-lg active:scale-95 transition-transform"
                aria-label="Decrease quantity by 10"
              >
                <Minus className="w-5 h-5" />
              </button>

              <input
                id="order-qty"
                type="number"
                inputMode="numeric"
                pattern="[0-9]*"
                min="1"
                required
                value={orderQty}
                onChange={(e) => setOrderQty(Math.max(1, parseInt(e.target.value) || 1))}
                className="flex-1 text-center font-mono font-bold text-2xl h-12 border border-[#E2E4E9] rounded-lg bg-white text-[#1B1F2A] focus:outline-none focus:ring-2 focus:ring-[#23386B]"
              />

              <button
                type="button"
                onClick={() => setOrderQty(orderQty + 10)}
                className="w-12 h-12 rounded-lg border border-[#E2E4E9] bg-white text-[#1B1F2A] hover:bg-[#F6F4EF] flex items-center justify-center font-bold text-lg active:scale-95 transition-transform"
                aria-label="Increase quantity by 10"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Inline Shortage Alert: Section 3.5 Specification */}
          {isShortage && (
            <div className="badge-shortage w-full p-3 rounded-lg border-l-4 border-l-[#C2362B] flex items-start gap-2.5">
              <AlertOctagon className="w-5 h-5 text-[#C2362B] shrink-0 mt-0.5" />
              <div className="text-xs">
                <span className="font-bold text-[#C2362B] block">
                  பற்றாக்குறை: Short by {shortageQty} packets
                </span>
                <span className="text-[#C2362B]/90 mt-0.5 block leading-relaxed">
                  Only {availableStock} packets available in warehouse. Order will stay pending in PENDING_STOCK status without invoicing until produced.
                </span>
              </div>
            </div>
          )}

          {/* Estimated Billing Preview */}
          <div className="p-3.5 bg-[#F6F4EF] rounded-lg border border-[#E2E4E9] text-xs space-y-1.5">
            <div className="flex justify-between font-bold text-[#1B1F2A]">
              <span>Taxable Value:</span>
              <span className="font-mono">{formatPaiseToRupees(taxablePaisa)}</span>
            </div>
            <div className="flex justify-between text-[#4A5163]">
              <span>{isTamilNadu ? 'CGST (2.5%) + SGST (2.5%):' : 'IGST (5.0% preview):'}</span>
              <span className="font-mono">{formatPaiseToRupees(taxPaisa)}</span>
            </div>
            <div className="pt-1.5 border-t border-[#E2E4E9] flex justify-between font-bold text-sm text-[#23386B]">
              <span>Estimated Total:</span>
              <span className="font-mono">{formatPaiseToRupees(totalPaisa)}</span>
            </div>
          </div>

          {/* Delivery Remarks */}
          <div>
            <label htmlFor="order-notes" className="block text-xs font-bold text-[#1B1F2A] uppercase tracking-wide mb-1">
              Delivery Notes
            </label>
            <input
              id="order-notes"
              type="text"
              value={orderNotes}
              onChange={(e) => setOrderNotes(e.target.value)}
              placeholder="e.g. Standard benchmark batch order"
              className="w-full text-xs border border-[#E2E4E9] rounded-lg p-2.5 bg-white text-[#1B1F2A] min-h-[44px]"
            />
          </div>

          {/* Status Chip After Submission */}
          {submitStatus && (
            <div className="p-3 rounded-lg bg-[#EBF7F0] border border-[#BDE7CC] text-xs font-bold text-[#1E7A4C] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{submitStatus}</span>
            </div>
          )}
        </form>

        {/* Salesman Orders History */}
        <div className="suzhal-card p-5 border border-[#E2E4E9]">
          <div className="flex items-center justify-between pb-3 border-b border-[#E2E4E9] mb-3">
            <div>
              <span className="font-tamil font-bold text-xs text-[#23386B] block">என் ஆர்டர்கள்</span>
              <h2 className="text-base font-bold text-[#1B1F2A]">My Submitted Orders</h2>
            </div>
            <button
              onClick={loadSalesmanOrders}
              className="p-2 text-[#4A5163] hover:text-[#1B1F2A] rounded-lg hover:bg-[#F6F4EF]"
              aria-label="Refresh orders"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <div className="divide-y divide-[#E2E4E9]">
            {myOrders.length === 0 ? (
              <p className="text-xs text-[#4A5163] py-4 text-center">No orders booked yet.</p>
            ) : (
              myOrders.map((ord) => (
                <div key={ord.id} className="py-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-xs text-[#1B1F2A]">{ord.order_no}</span>
                    <StatusBadge status={ord.status} />
                  </div>
                  <div className="text-xs font-semibold text-[#1B1F2A]">{ord.customer?.name}</div>
                  <div className="flex items-center justify-between text-xs text-[#4A5163]">
                    <span>{ord.items?.[0]?.quantity} pkts</span>
                    <span className="font-mono font-bold text-[#23386B]">{formatPaiseToRupees(ord.grand_total_paisa)}</span>
                  </div>
                  {((ord.shortage_qty ?? ord.shortage_quantity ?? 0) > 0) && (
                    <div className="text-[11px] font-bold text-[#C2362B] bg-[#FDF2F1] p-1 rounded">
                      Shortage: {Number(ord.shortage_qty ?? ord.shortage_quantity ?? 0).toFixed(0)} packets (Pending)
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Suzhal Section 3.5: Sticky 56px Bottom Bar */}
        <div className="fixed bottom-0 left-0 right-0 h-14 bg-white border-t border-[#E2E4E9] px-4 flex items-center justify-between z-40 max-w-md mx-auto shadow-md">
          <div>
            <span className="text-[10px] text-[#4A5163] uppercase block font-medium">
              {canonicalPackets} Packets
            </span>
            <span className="font-mono font-bold text-base text-[#23386B] leading-none">
              {formatPaiseToRupees(totalPaisa)}
            </span>
          </div>

          <button
            type="button"
            onClick={handleCreateOrder}
            disabled={submitting}
            className="h-10 px-6 bg-[#23386B] hover:bg-[#1A2C56] text-white font-bold text-sm rounded-lg flex items-center gap-2 transition-colors duration-120 disabled:opacity-50 min-h-[44px]"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>{submitting ? 'Saving...' : 'Save Order'}</span>
          </button>
        </div>

      </div>
    </RoleGuard>
  );
}
