import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { apiClient, ApiClientError } from '../lib/api-client';
import type { OrderDto, OrderSummaryCountsDto } from '../types/api';
import { formatTimestamp, ProviderLabel, StatusIndicator } from './StatusIndicator';

interface CustomerDashboardViewProps {
  token: string;
  mode: 'dashboard' | 'orders';
  onCreateOrder: () => void;
  onSelectOrder: (orderId: string) => void;
  onViewAllOrders: () => void;
}

const EMPTY_COUNTS: OrderSummaryCountsDto = {
  total: 0,
  pending: 0,
  provisioning: 0,
  active: 0,
  failed: 0,
};

export function CustomerDashboardView({
  token,
  mode,
  onCreateOrder,
  onSelectOrder,
  onViewAllOrders,
}: CustomerDashboardViewProps) {
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [counts, setCounts] = useState<OrderSummaryCountsDto>(EMPTY_COUNTS);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const pageSize = mode === 'dashboard' ? 5 : 10;

  async function loadOrders(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await apiClient.listOrders(token, { page, pageSize });
      setOrders(res.orders);
      setCounts(res.counts);
      setTotalPages(res.totalPages);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to load your orders.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    void loadOrders(false);
  }, [token, page, mode]);

  useEffect(() => {
    const hasInFlight = counts.pending > 0 || counts.provisioning > 0;
    if (!hasInFlight) return;
    const timer = setInterval(() => {
      void loadOrders(true);
    }, 2500);
    return () => clearInterval(timer);
  }, [counts.pending, counts.provisioning, page, mode, token]);

  const kpis = [
    { label: 'Total Orders', value: counts.total },
    { label: 'Pending', value: counts.pending },
    { label: 'Provisioning', value: counts.provisioning },
    { label: 'Active', value: counts.active },
    { label: 'Failed', value: counts.failed },
  ];

  return (
    <div className="space-y-6">
      {mode === 'dashboard' && (
        <section
          aria-label="Order summary metrics"
          className="grid grid-cols-2 sm:grid-cols-5 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200"
        >
          {kpis.map((kpi) => (
            <div key={kpi.label} className="px-5 py-4">
              <div className="text-xs font-medium text-slate-500">{kpi.label}</div>
              <div className="mt-1.5 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                {loading ? '—' : kpi.value}
              </div>
            </div>
          ))}
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {mode === 'dashboard' ? 'Recent Orders' : `Your Orders (${total})`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select an order to inspect individual mailbox statuses and audit history.
            </p>
          </div>
          {mode === 'dashboard' && total > 5 && (
            <button
              type="button"
              onClick={onViewAllOrders}
              className="text-sm font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
            >
              View all ({total})
            </button>
          )}
        </div>

        {loading ? (
          <div className="divide-y divide-slate-200">
            {[1, 2, 3].map((row) => (
              <div key={row} className="px-6 py-4 flex items-center justify-between gap-4">
                <div className="h-4 w-44 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-28 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-20 bg-slate-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-6 flex items-center justify-between gap-4">
            <p className="text-sm text-red-700">{error}</p>
            <button
              type="button"
              onClick={() => void loadOrders(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">No mailbox orders yet</p>
            <p className="mt-1 text-sm text-slate-500">
              Create your first Google Workspace or Microsoft 365 provisioning order to get started.
            </p>
            <button
              type="button"
              onClick={onCreateOrder}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>New Order</span>
            </button>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Domain</th>
                    <th className="py-2.5 px-4">Provider</th>
                    <th className="py-2.5 px-4 text-right">Mailboxes</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Created</th>
                    <th className="py-2.5 px-4 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {orders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-medium text-slate-900">
                        <div>{ord.domain}</div>
                        <div className="text-xs font-mono text-slate-400">{ord.id}</div>
                      </td>
                      <td className="py-3 px-4">
                        <ProviderLabel provider={ord.provider} />
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {ord.mailboxCount}
                      </td>
                      <td className="py-3 px-4">
                        <StatusIndicator status={ord.status} />
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {formatTimestamp(ord.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onSelectOrder(ord.id)}
                          className="text-sm font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap cursor-pointer"
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {mode === 'orders' && totalPages > 1 && (
              <div className="px-6 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
                <span className="tabular-nums">
                  Page {page} of {totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 border border-slate-300 rounded-md bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="px-3 py-1.5 border border-slate-300 rounded-md bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
