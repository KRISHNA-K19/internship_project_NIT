import { supabase } from './supabaseClient';
import { UnitType } from './types';

export interface OfflineOrderItem {
  item_id: string;
  item_name: string;
  quantity: number;
  unit: UnitType;
  unit_price_paisa: number;
}

export interface OfflineOrder {
  idempotency_key: string;
  customer_id: string;
  customer_name: string;
  items: OfflineOrderItem[];
  notes?: string;
  created_at: string;
  sync_status: 'PENDING_SYNC' | 'SYNCED' | 'FAILED';
  server_order_no?: string;
  server_status?: string;
  error_message?: string;
}

const STORAGE_KEY = 'vibevault_offline_orders_v1';

export function getOfflineOrders(): OfflineOrder[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Failed to read offline orders from localStorage', e);
    return [];
  }
}

export function saveOfflineOrder(order: Omit<OfflineOrder, 'created_at' | 'sync_status'>): OfflineOrder {
  const existing = getOfflineOrders();
  const newOrder: OfflineOrder = {
    ...order,
    created_at: new Date().toISOString(),
    sync_status: 'PENDING_SYNC',
  };
  existing.unshift(newOrder);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
  } catch (e) {
    console.error('Failed to save offline order to localStorage', e);
  }
  return newOrder;
}

export function updateOfflineOrder(idempotency_key: string, updates: Partial<OfflineOrder>): void {
  const existing = getOfflineOrders();
  const idx = existing.findIndex(o => o.idempotency_key === idempotency_key);
  if (idx !== -1) {
    existing[idx] = { ...existing[idx], ...updates };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
    } catch (e) {
      console.error('Failed to update offline order in localStorage', e);
    }
  }
}

export function clearSyncedOrders(): void {
  const existing = getOfflineOrders().filter(o => o.sync_status !== 'SYNCED');
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
  } catch (e) {
    console.error('Failed to clear synced offline orders', e);
  }
}

export async function syncPendingOrders(): Promise<{ syncedCount: number; errors: string[] }> {
  const orders = getOfflineOrders();
  const pending = orders.filter(o => o.sync_status === 'PENDING_SYNC' || o.sync_status === 'FAILED');
  let syncedCount = 0;
  const errors: string[] = [];

  for (const order of pending) {
    try {
      const payloadItems = order.items.map(it => ({
        item_id: it.item_id,
        quantity: it.quantity,
        unit: it.unit,
      }));

      const { data, error } = await supabase.rpc('rpc_submit_sales_order', {
        p_customer_id: order.customer_id,
        p_items: payloadItems,
        p_idempotency_key: order.idempotency_key,
        p_notes: order.notes || null,
      });

      if (error) {
        updateOfflineOrder(order.idempotency_key, {
          sync_status: 'FAILED',
          error_message: error.message,
        });
        errors.push(`Order for ${order.customer_name}: ${error.message}`);
      } else {
        updateOfflineOrder(order.idempotency_key, {
          sync_status: 'SYNCED',
          server_order_no: data?.order_no,
          server_status: data?.status,
          error_message: undefined,
        });
        syncedCount++;
      }
    } catch (err: any) {
      const msg = err.message || 'Unknown network error';
      updateOfflineOrder(order.idempotency_key, {
        sync_status: 'FAILED',
        error_message: msg,
      });
      errors.push(`Order for ${order.customer_name}: ${msg}`);
    }
  }

  return { syncedCount, errors };
}
