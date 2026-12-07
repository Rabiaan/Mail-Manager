import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { apiClient, ApiClientError } from '../lib/api-client';
import type { OrderDetailDto, Role } from '../types/api';
import { formatTimestamp, ProviderLabel, StatusIndicator } from './StatusIndicator';

interface OrderDetailViewProps {
  token: string;
  orderId: string;
  userRole: Role;
  onBack: () => void;
  replayNotice?: boolean;
}

export function OrderDetailView({
  token,
  orderId,
  userRole,
  onBack,
  replayNotice = false,
}: OrderDetailViewProps) {
  const [order, setOrder] = useState<OrderDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmRetryOpen, setConfirmRetryOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const processingRef = useRef(false);

  async function fetchDetail(silent = false) {
    if (!silent) setLoading(true);
    try {
      const res = await apiClient.getOrder(token, orderId);
      setOrder(res.order);
      setError(null);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to load order details.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  async function runProcessingStep() {
    if (processingRef.current) return;
    processingRef.current = true;
    try {
      const res = await apiClient.processOrder(token, orderId);
      setOrder(res.order);
      setError(null);
    } catch {
      await fetchDetail(true);
    } finally {
      processingRef.current = false;
    }
  }

  useEffect(() => {
    void fetchDetail(false);
  }, [orderId, token]);

  useEffect(() => {
    if (!order) return;
    if (order.status !== 'PENDING' && order.status !== 'PROVISIONING') {
      return;
    }
    void runProcessingStep();
    const timer = setInterval(() => {
      void runProcessingStep();
    }, 2000);
    return () => clearInterval(timer);
  }, [order?.status, orderId, token]);

  async function handleConfirmRetry() {
    if (!order || retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      const res = await apiClient.retryOrder(token, order.id);
      setOrder(res.order);
      setConfirmRetryOpen(false);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setRetryError(err.message);
      } else {
        setRetryError('Failed to queue order retry.');
      }
    } finally {
      setRetrying(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-5 w-32 bg-slate-200 rounded animate-pulse" />
        <div className="h-36 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="h-64 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (error || !order) {
    return (
      <div>
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back</span>
        </button>
        <div className="bg-white border border-red-200 rounded-lg p-6">
          <p className="text-sm font-medium text-red-700">{error ?? 'Order not found.'}</p>
        </div>
      </div>
    );
  }

  const activeMailboxes = order.mailboxes.filter((m) => m.status === 'ACTIVE').length;
  const failedMailboxes = order.mailboxes.filter((m) => m.status === 'FAILED').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Orders</span>
        </button>

        {userRole === 'ADMIN' && order.status === 'FAILED' && (
          <button
            type="button"
            onClick={() => {
              setRetryError(null);
              setConfirmRetryOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Retry Failed Order</span>
          </button>
        )}
      </div>

      {replayNotice && (
        <div className="p-3.5 text-sm text-blue-800 bg-blue-50 border border-blue-200 rounded-md">
          Idempotent replay detected: returned your existing order matching this Idempotency-Key.
        </div>
      )}

      {/* Order Summary */}
      <section className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-3 text-xs text-slate-500">
              <span className="font-mono">{order.id}</span>
              <span aria-hidden="true">·</span>
              <StatusIndicator status={order.status} />
            </div>
            <h2 className="mt-1.5 text-xl font-bold text-slate-900">{order.domain}</h2>
            {userRole === 'ADMIN' && order.customerEmail && (
              <p className="mt-1 text-sm text-slate-600">
                Customer: {order.customerName} ({order.customerEmail})
              </p>
            )}
          </div>

          <div className="text-right text-sm tabular-nums">
            <div className="font-semibold text-slate-900">
              {activeMailboxes} / {order.mailboxCount} Active
            </div>
            {failedMailboxes > 0 && (
              <div className="text-xs text-red-600 mt-0.5">
                {failedMailboxes} failed
              </div>
            )}
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Provider</dt>
            <dd className="mt-1">
              <ProviderLabel provider={order.provider} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Created</dt>
            <dd className="mt-1 font-mono text-xs text-slate-800 tabular-nums">
              {formatTimestamp(order.createdAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Last Updated</dt>
            <dd className="mt-1 font-mono text-xs text-slate-800 tabular-nums">
              {formatTimestamp(order.updatedAt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Completed</dt>
            <dd className="mt-1 font-mono text-xs text-slate-800 tabular-nums">
              {formatTimestamp(order.completedAt)}
            </dd>
          </div>
        </dl>
      </section>

      {/* Mailboxes Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-900">
            Provisioned Mailboxes ({order.mailboxes.length})
          </h3>
          {(order.status === 'PENDING' || order.status === 'PROVISIONING') && (
            <span className="text-xs text-slate-500">Updating automatically</span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4 w-12">#</th>
                <th className="py-2.5 px-4">Mailbox Address</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Provider Ref</th>
                <th className="py-2.5 px-4">Diagnostics</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {order.mailboxes.map((mb) => (
                <tr key={mb.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-500 tabular-nums">
                    {mb.mailboxIndex}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-900">
                    {mb.emailAddress}
                  </td>
                  <td className="py-2.5 px-4">
                    <StatusIndicator status={mb.status} />
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-600">
                    {mb.providerReference ?? '—'}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-red-700">
                    {mb.errorMessage ?? <span className="text-slate-400">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Audit History */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h3 className="text-base font-semibold text-slate-900">
            Audit History ({order.auditLogs.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Transition</th>
                <th className="py-2.5 px-4">Actor</th>
                <th className="py-2.5 px-4">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {order.auditLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                    {formatTimestamp(log.createdAt)}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-900 whitespace-nowrap">
                    {log.previousStatus ? `${log.previousStatus} → ${log.newStatus}` : `CREATED → ${log.newStatus}`}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                    {log.actorEmail ?? 'System Worker'}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-700">
                    {log.reason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Retry Confirmation Modal */}
      {confirmRetryOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="retry-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-6">
            <h3 id="retry-modal-title" className="text-base font-semibold text-slate-900">
              Retry Failed Order
            </h3>
            <p className="mt-2 text-sm text-slate-600">
              This will transition <span className="font-mono text-slate-900">{order.domain}</span> from{' '}
              <span className="font-mono">FAILED</span> to <span className="font-mono">PENDING</span>.
              The {activeMailboxes} already active mailbox(es) will be preserved, and only the remaining {failedMailboxes} mailbox(es) will be re-provisioned.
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
                onClick={() => setConfirmRetryOpen(false)}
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
                {retrying ? 'Re-queuing...' : 'Confirm Retry'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
