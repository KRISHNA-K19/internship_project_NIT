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
  AlertCircle, 
  Search, 
  History, 
  TrendingUp, 
  PackageCheck 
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

  // Form State
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('');
  const [selectedItemId, setSelectedItemId] = useState<string>('');
  const [orderQty, setOrderQty] = useState<number>(150);
  const [orderUnit, setOrderUnit] = useState<'PACKET' | 'CARTON'>('PACKET');
  const [orderNotes, setOrderNotes] = useState<string>('Standard retail replenishment');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [customerSearch, setCustomerSearch] = useState<string>('');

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

  // Exact Integer Paise Calculations for display
  const canonicalPackets = orderUnit === 'CARTON' ? orderQty * 20 : orderQty;
  const unitPricePaisa = selectedItem?.selling_price_paisa || 5000; // ₹50.00
  const taxablePaisa = BigInt(canonicalPackets) * BigInt(unitPricePaisa);
  const isTamilNadu = selectedCustomer?.state_code === '33';
  const taxRate = selectedItem?.gst_rate_percent || 5.0;
  const taxPaisa = (taxablePaisa * BigInt(Math.round(taxRate * 100))) / BigInt(10000);
  const totalPaisa = taxablePaisa + taxPaisa;

  async function handleCreateOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCustomerId || !selectedItemId || orderQty <= 0) return;

    setSubmitting(true);
    setSubmitSuccess(null);

    // Generate unique idempotency key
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
      // Save directly to offline queue
      saveOfflineOrder(orderPayload);
      setOfflineOrders(getOfflineOrders());
      setSubmitSuccess('Saved offline! Order will automatically sync when network is restored.');
      setSubmitting(false);
      return;
    }

    try {
      // Online RPC submission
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
        setSubmitSuccess(null);
        alert(`Order Submission Failed: ${error.message}`);
      } else {
        setSubmitSuccess(`Order ${data.order_no} submitted successfully! Status: ${data.status}`);
        clearSyncedOrders();
        setOfflineOrders(getOfflineOrders());
        await loadSalesmanOrders();
      }
    } catch (err: any) {
      saveOfflineOrder(orderPayload);
      setOfflineOrders(getOfflineOrders());
      setSubmitSuccess('Offline mode active. Order queued locally and will sync when reconnected.');
    } finally {
      setSubmitting(false);
    }
  }

  const filteredCustomers = customers.filter(c => 
    c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
    c.address.toLowerCase().includes(customerSearch.toLowerCase())
  );

  const pendingOfflineCount = offlineOrders.filter(o => o.sync_status === 'PENDING_SYNC' || o.sync_status === 'FAILED').length;

  return (
    <RoleGuard allowedRoles={['salesman', 'admin', 'owner']}>
      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        
        {/* Mobile Header & Offline Status */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-amber-700">Mobile Sales Portal</span>
              <h1 className="text-2xl font-black text-gray-900 tracking-tight flex items-center gap-2">
                <ShoppingBag className="h-6 w-6 text-amber-600" /> Fast Order Booking
              </h1>
              <p className="text-xs text-gray-600 mt-1">
                Field order booking with local offline queue & automated duplicate prevention.
              </p>
            </div>

            {/* Offline Sync Controls */}
            <div className="flex items-center gap-2">
              {pendingOfflineCount > 0 ? (
                <button
                  type="button"
                  onClick={handleAutoSync}
                  disabled={syncing || !isOnline}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-amber-600 text-white text-xs font-bold rounded-lg hover:bg-amber-700 shadow-sm disabled:opacity-50 min-h-[44px]"
                >
                  <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
                  Sync {pendingOfflineCount} Offline Order(s)
                </button>
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-emerald-700 font-semibold bg-emerald-50 px-3 py-2 rounded-lg border border-emerald-200">
                  <CheckCircle2 className="h-4 w-4" /> All Orders Synced
                </div>
              )}
            </div>
          </div>

          {syncMessage && (
            <div className="mt-3 p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-lg flex items-center gap-2" role="status">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{syncMessage}</span>
            </div>
          )}
        </div>

        {/* Fast Order Entry Form */}
        <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden" aria-labelledby="order-entry-heading">
          <div className="px-5 py-4 border-b border-gray-200 bg-amber-50/50 flex items-center justify-between">
            <h2 id="order-entry-heading" className="font-bold text-gray-900 flex items-center gap-2 text-base">
              <PlusCircle className="h-5 w-5 text-amber-700" /> New Field Order Entry
            </h2>
            <span className="text-xs font-mono font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded">
              {orderUnit === 'CARTON' ? `${orderQty * 20} Pkts` : `${orderQty} Pkts`}
            </span>
          </div>

          <form onSubmit={handleCreateOrder} className="p-5 sm:p-6 space-y-5">
            {submitSuccess && (
              <div className="p-3.5 bg-emerald-50 border border-emerald-300 text-emerald-900 text-sm rounded-lg flex items-center gap-2" role="status">
                <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                <span>{submitSuccess}</span>
              </div>
            )}

            {/* Customer Selection with Search */}
            <div>
              <label htmlFor="customer-select" className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                Select Retailer / Customer *
              </label>
              
              <div className="relative mb-2">
                <Search className="h-4 w-4 absolute left-3 top-3 text-gray-400" />
                <input
                  type="search"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Filter customers by name or city..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:outline-none"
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
                className="w-full text-sm border border-gray-300 rounded-lg p-3 bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none font-medium min-h-[48px]"
              >
                {filteredCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.address} ({c.state_code === '33' ? 'Tamil Nadu' : 'Karnataka'} / GST: {c.gstin})
                  </option>
                ))}
              </select>

              {selectedCustomer && (
                <div className="mt-2 text-xs text-gray-600 bg-gray-50 p-2.5 rounded border border-gray-200 flex flex-wrap justify-between gap-2">
                  <span><strong>GSTIN:</strong> {selectedCustomer.gstin}</span>
                  <span><strong>State:</strong> {isTamilNadu ? 'Tamil Nadu (Intrastate 2.5% + 2.5%)' : 'Karnataka (Interstate 5.0%)'}</span>
                </div>
              )}
            </div>

            {/* Product & Quantity Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="item-select" className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                  Packaged Product *
                </label>
                <select
                  id="item-select"
                  required
                  value={selectedItemId}
                  onChange={(e) => setSelectedItemId(e.target.value)}
                  className="w-full text-sm border border-gray-300 rounded-lg p-3 bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none font-medium min-h-[48px]"
                >
                  {items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.code}) — {formatPaiseToRupees(i.selling_price_paisa)} / pkt
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="order-unit" className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1.5">
                    Order Unit
                  </label>
                  <select
                    id="order-unit"
                    value={orderUnit}
                    onChange={(e) => setOrderUnit(e.target.value as any)}
                    className="w-full text-sm border border-gray-300 rounded-lg p-3 bg-white focus:ring-2 focus:ring-amber-500 focus:outline-none font-medium min-h-[48px]"
                  >
                    <option value="PACKET">Packet</option>
                    <option value="CARTON">Carton (20 pkts)</option>
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="order-qty" className="block text-xs font-bold text-gray-700 uppercase tracking-wide">
                      Quantity *
                    </label>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setOrderQty(150)}
                        className={`text-[10px] px-1.5 py-0.5 rounded font-bold border transition-colors ${
                          orderQty === 150 ? 'bg-amber-600 text-white border-amber-600' : 'bg-gray-100 text-gray-700 border-gray-300 hover:bg-gray-200'
                        }`}
                        title="Benchmark: Retailer A (150 pkts)"
                      >
                        150
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrderQty(120)}
                        className={`text-[10px] px-1.5 py-0.5 rounded font-bold border transition-colors ${
                          orderQty === 120 ? 'bg-amber-600 text-white border-amber-600' : 'bg-gray-100 text-gray-700 border-gray-300 hover:bg-gray-200'
                        }`}
                        title="Benchmark: Distributor B (120 pkts)"
                      >
                        120
                      </button>
                    </div>
                  </div>
                  <input
                    id="order-qty"
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={orderQty}
                    onChange={(e) => setOrderQty(Math.max(1, parseInt(e.target.value) || 1))}
                    className="w-full text-sm font-bold border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-amber-500 focus:outline-none min-h-[48px]"
                  />
                </div>
              </div>
            </div>

            {/* Live Pricing & Tax Estimation Card (Exact Integer Arithmetic) */}
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 text-xs space-y-2">
              <div className="font-bold text-amber-900 text-sm flex items-center justify-between">
                <span>Estimated Billing Preview</span>
                <span className="font-mono text-xs text-amber-800">
                  {canonicalPackets} packets @ {formatPaiseToRupees(unitPricePaisa)}
                </span>
              </div>
              
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-amber-200">
                <div>
                  <span className="text-gray-500 block">Taxable Value:</span>
                  <span className="font-mono font-bold text-gray-900">{formatPaiseToRupees(taxablePaisa)}</span>
                </div>
                <div>
                  <span className="text-gray-500 block">
                    {isTamilNadu ? 'CGST (2.5%):' : 'IGST (5%):'}
                  </span>
                  <span className="font-mono font-bold text-gray-900">
                    {formatPaiseToRupees(isTamilNadu ? taxPaisa / BigInt(2) : taxPaisa)}
                  </span>
                </div>
                {isTamilNadu && (
                  <div>
                    <span className="text-gray-500 block">SGST (2.5%):</span>
                    <span className="font-mono font-bold text-gray-900">{formatPaiseToRupees(taxPaisa / BigInt(2))}</span>
                  </div>
                )}
                <div>
                  <span className="text-amber-900 font-bold block">Estimated Total:</span>
                  <span className="font-mono text-sm font-black text-amber-950">{formatPaiseToRupees(totalPaisa)}</span>
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="order-notes" className="block text-xs font-bold text-gray-700 uppercase tracking-wide mb-1">
                Delivery Notes / Retail Remarks
              </label>
              <input
                id="order-notes"
                type="text"
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="e.g. Standard benchmark batch order for Retailer A"
                className="w-full text-sm border border-gray-300 rounded-lg p-2.5 focus:ring-2 focus:ring-amber-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 px-4 bg-amber-600 text-white font-bold text-base rounded-xl hover:bg-amber-700 shadow-md transition-all active:scale-[0.99] disabled:opacity-50 min-h-[50px] flex items-center justify-center gap-2"
            >
              <ShoppingBag className="h-5 w-5" />
              {submitting ? 'Submitting Order...' : isOnline ? 'Submit Sales Order' : 'Queue Order Offline'}
            </button>
          </form>
        </section>

        {/* Offline Queue Section */}
        {offlineOrders.length > 0 && (
          <section className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                <WifiOff className="h-4 w-4 text-amber-600" /> Local Offline Queue ({offlineOrders.length})
              </h3>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    localStorage.removeItem('vibevault_offline_orders_v1');
                    setOfflineOrders([]);
                  }}
                  className="text-xs text-rose-600 hover:text-rose-800 underline"
                >
                  Clear Queue
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearSyncedOrders();
                    setOfflineOrders(getOfflineOrders());
                  }}
                  className="text-xs text-gray-500 hover:text-gray-800 underline"
                >
                  Clear Synced
                </button>
              </div>
            </div>
            
            <div className="divide-y divide-gray-100 text-xs">
              {offlineOrders.map((o) => (
                <div key={o.idempotency_key} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-gray-900">{o.customer_name}</div>
                    <div className="text-gray-500 font-mono text-[11px]">
                      {o.items[0]?.quantity} {o.items[0]?.unit} • Key: {o.idempotency_key.substring(0, 8)}...
                    </div>
                    {o.error_message && (
                      <div className="text-rose-600 text-[11px] mt-0.5">{o.error_message}</div>
                    )}
                  </div>
                  <div className="text-right">
                    <StatusBadge status={o.sync_status} size="sm" />
                    {o.server_order_no && (
                      <div className="text-[11px] font-mono text-emerald-700 mt-0.5">{o.server_order_no}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Salesman Orders History (RLS Protected) */}
        <section className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden" aria-labelledby="order-history-heading">
          <div className="px-5 py-4 border-b border-gray-200 flex items-center justify-between bg-gray-50">
            <div>
              <h2 id="order-history-heading" className="font-bold text-gray-900 text-base flex items-center gap-2">
                <History className="h-5 w-5 text-gray-700" /> My Orders & Customer Sales
              </h2>
              <span className="text-xs text-gray-500">
                Displaying orders created by {profile?.full_name} (Row Level Security Active)
              </span>
            </div>
            <button
              type="button"
              onClick={loadSalesmanOrders}
              className="p-2 text-gray-500 hover:text-gray-800 rounded-lg hover:bg-gray-200 min-h-[44px] min-w-[44px] flex items-center justify-center"
              aria-label="Refresh orders list"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>

          <div className="divide-y divide-gray-200">
            {myOrders.length === 0 ? (
              <div className="p-8 text-center text-gray-500 text-sm">
                No orders submitted yet by your account.
              </div>
            ) : (
              myOrders.map((ord) => (
                <div key={ord.id} className="p-4 sm:p-5 hover:bg-gray-50 transition-colors">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-gray-900 text-sm">{ord.order_no}</span>
                      <StatusBadge status={ord.status} />
                      {((ord.shortage_qty ?? ord.shortage_quantity ?? 0) > 0) && (
                        <span className="text-[11px] bg-rose-100 text-rose-800 font-bold px-2 py-0.5 rounded">
                          Shortage: {Number(ord.shortage_qty ?? ord.shortage_quantity ?? 0).toFixed(0)} pkts
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-gray-500">{ord.order_date}</span>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div>
                      <span className="font-semibold text-gray-900 block">{ord.customer?.name}</span>
                      <span className="text-gray-600">
                        {ord.items?.[0] ? `${Number(ord.items[0].quantity).toFixed(0)} ${ord.items[0].unit} of ${ord.items[0].item?.name || 'Murukku 200 g'}` : ''}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-sm text-gray-900 block">
                        {formatPaiseToRupees(ord.grand_total_paisa)}
                      </span>
                      <span className="text-[11px] text-gray-500 font-mono">
                        Taxable: {formatPaiseToRupees(ord.total_taxable_paisa || ord.taxable_amount_paisa || 0)}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

      </main>
    </RoleGuard>
  );
}
