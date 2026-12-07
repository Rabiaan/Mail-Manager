import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { apiClient, ApiClientError } from '../lib/api-client';
import type {
  OrderDto,
  OrderStatus,
  OrderSummaryCountsDto,
  Provider,
} from '../types/api';
import { formatTimestamp, ProviderLabel, StatusIndicator } from './StatusIndicator';

interface AdminOrdersViewProps {
  token: string;
  onSelectOrder: (orderId: string) => void;
}

const EMPTY_COUNTS: OrderSummaryCountsDto = {
  total: 0,
  pending: 0,
  provisioning: 0,
  active: 0,
  failed: 0,
};

const STATUS_FILTERS: Array<{ label: string; value: OrderStatus | 'ALL' }> = [
  { label: 'All', value: 'ALL' },
  { label: 'Pending', value: 'PENDING' },
  { label: 'Provisioning', value: 'PROVISIONING' },
  { label: 'Active', value: 'ACTIVE' },
  { label: 'Failed', value: 'FAILED' },
];

const PROVIDER_FILTERS: Array<{ label: string; value: Provider | 'ALL' }> = [
  { label: 'All Providers', value: 'ALL' },
  { label: 'Google', value: 'GOOGLE' },
  { label: 'Microsoft', value: 'MICROSOFT' },
];

export function AdminOrdersView({ token, onSelectOrder }: AdminOrdersViewProps) {
  const [orders, setOrders] = useState<OrderDto[]>([]);
  const [counts, setCounts] = useState<OrderSummaryCountsDto>(EMPTY_COUNTS);
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'ALL'>('ALL');
  const [providerFilter, setProviderFilter] = useState<Provider | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [retryTarget, setRetryTarget] = useState<OrderDto | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const pageSize = 10;

  async function loadAdminOrders(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await apiClient.listOrders(token, {
        status: statusFilter === 'ALL' ? undefined : statusFilter,
        provider: providerFilter === 'ALL' ? undefined : providerFilter,
        page,
        pageSize,
      });
      setOrders(res.orders);
      setCounts(res.counts);
      setTotalPages(res.totalPages);
      setTotal(res.total);
      setError(null);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to load orders.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  useEffect(() => {
    void loadAdminOrders(false);
  }, [token, statusFilter, providerFilter, page]);

  useEffect(() => {
    const hasInFlight = counts.pending > 0 || counts.provisioning > 0;
    if (!hasInFlight) return;
    const timer = setInterval(() => {
      void loadAdminOrders(true);
    }, 2500);
    return () => clearInterval(timer);
  }, [counts.pending, counts.provisioning, statusFilter, providerFilter, page, token]);

  async function handleConfirmRetry() {
    if (!retryTarget || retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      await apiClient.retryOrder(token, retryTarget.id);
      setRetryTarget(null);
      await loadAdminOrders(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setRetryError(err.message);
      } else {
        setRetryError('Failed to retry order.');
      }
    } finally {
      setRetrying(false);
    }
  }

  const kpis = [
    { label: 'All Orders', value: counts.total },
    { label: 'Pending', value: counts.pending },
    { label: 'Provisioning', value: counts.provisioning },
    { label: 'Active', value: counts.active },
    { label: 'Failed', value: counts.failed },
  ];

  return (
    <div className="space-y-6">
      <section
        aria-label="Global order summary"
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

      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {STATUS_FILTERS.map((item) => {
                const active = statusFilter === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => {
                      setStatusFilter(item.value);
                      setPage(1);
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {PROVIDER_FILTERS.map((item) => {
                const active = providerFilter === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => {
                      setProviderFilter(item.value);
                      setPage(1);
                    }}
                    className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="text-xs text-slate-500 tabular-nums">
            Showing {orders.length} of {total} orders
          </div>
        </div>

        {loading ? (
          <div className="divide-y divide-slate-200">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="px-6 py-4 flex items-center justify-between gap-4">
                <div className="h-4 w-48 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-32 bg-slate-100 rounded animate-pulse" />
                <div className="h-4 w-24 bg-slate-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="p-6 flex items-center justify-between gap-4">
            <p className="text-sm text-red-700">{error}</p>
            <button
              type="button"
              onClick={() => void loadAdminOrders(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              Retry Load
            </button>
          </div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-slate-900">No orders match these filters</p>
            <p className="mt-1 text-sm text-slate-500">
              Adjust your status or provider filter to view orders across all customers.
            </p>
            {(statusFilter !== 'ALL' || providerFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('ALL');
                  setProviderFilter('ALL');
                  setPage(1);
                }}
                className="mt-4 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-4">Customer</th>
                    <th className="py-2.5 px-4">Domain</th>
                    <th className="py-2.5 px-4">Provider</th>
                    <th className="py-2.5 px-4 text-right">Mailboxes</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Created</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm">
                  {orders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="text-sm font-medium text-slate-900">
                          {ord.customerName ?? 'Customer'}
                        </div>
                        <div className="text-xs text-slate-500">{ord.customerEmail}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{ord.domain}</div>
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
                        <div className="inline-flex items-center gap-3 whitespace-nowrap">
                          {ord.status === 'FAILED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRetryError(null);
                                setRetryTarget(ord);
                              }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-800 cursor-pointer"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Retry</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectOrder(ord.id)}
                            className="text-sm font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                          >
                            Inspect
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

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
          </>
        )}
      </section>

      {retryTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-retry-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
            <h3 id="admin-retry-title" className="text-base font-semibold text-slate-900">
              Confirm Failed Order Retry
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              Re-queue order <span className="font-mono text-slate-900">{retryTarget.domain}</span> for{' '}
              {retryTarget.customerEmail}? Already active mailboxes are preserved, and failed mailboxes will be retried by the worker.
            </p>

            {retryError && (
              <div className="mt-3 p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
                {retryError}
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={retrying}
                onClick={() => setRetryTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={retrying}
                onClick={() => void handleConfirmRetry()}
                className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md cursor-pointer"
              >
                {retrying ? 'Re-queuing...' : 'Retry Order'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
