import { useState, type FormEvent } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { apiClient, ApiClientError } from '../lib/api-client';
import type { OrderDetailDto, Provider } from '../types/api';

interface CreateOrderViewProps {
  token: string;
  onBack: () => void;
  onOrderCreated: (order: OrderDetailDto, idempotentReplay: boolean) => void;
}

const DOMAIN_REGEX = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ord-${crypto.randomUUID()}`;
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function CreateOrderView({
  token,
  onBack,
  onOrderCreated,
}: CreateOrderViewProps) {
  const [domain, setDomain] = useState('');
  const [provider, setProvider] = useState<Provider>('GOOGLE');
  const [mailboxCount, setMailboxCount] = useState('5');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());
  const [fieldErrors, setFieldErrors] = useState<{
    domain?: string;
    mailboxCount?: string;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function validate(): { valid: boolean; normalizedDomain: string; parsedCount: number } {
    const errors: { domain?: string; mailboxCount?: string } = {};
    const normalized = domain.trim().toLowerCase();

    if (!normalized || normalized.length < 4 || normalized.length > 253 || !DOMAIN_REGEX.test(normalized)) {
      errors.domain = 'Enter a valid domain name (for example, outreach-acme.com).';
    }

    const parsedCount = Number(mailboxCount);
    if (!Number.isInteger(parsedCount) || parsedCount < 1 || parsedCount > 50) {
      errors.mailboxCount = 'Enter a whole number between 1 and 50.';
    }

    setFieldErrors(errors);
    return {
      valid: Object.keys(errors).length === 0,
      normalizedDomain: normalized,
      parsedCount,
    };
  }

  function handleFieldChangeResetKey(nextUpdater: () => void) {
    nextUpdater();
    // Generate a fresh key only when logical form payload changes.
    setIdempotencyKey(createIdempotencyKey());
    setSubmitError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const { valid, normalizedDomain, parsedCount } = validate();
    if (!valid) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      // Reuses the exact same idempotencyKey across retries of this logical submission.
      const res = await apiClient.createOrder(
        token,
        {
          domain: normalizedDomain,
          provider,
          mailboxCount: parsedCount,
        },
        idempotencyKey,
      );
      onOrderCreated(res.order, res.idempotentReplay);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setSubmitError(err.message);
      } else {
        setSubmitError('Network error submitting order. Click Place Order again to safely retry with the same idempotency key.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        <span>Back to Orders</span>
      </button>

      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="pb-5 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">
            Create Mailbox Provisioning Order
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Provision pre-warmed mailboxes on a target sending domain. Orders are queued atomically and processed by the background worker.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5" noValidate>
          <div>
            <label htmlFor="order-domain" className="block text-sm font-medium text-slate-700 mb-1.5">
              Sending domain
            </label>
            <input
              id="order-domain"
              type="text"
              value={domain}
              onChange={(e) =>
                handleFieldChangeResetKey(() => {
                  setDomain(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, domain: undefined }));
                })
              }
              placeholder="outreach-acme.com"
              className="w-full h-10 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            {fieldErrors.domain ? (
              <p className="mt-1.5 text-xs text-red-600">{fieldErrors.domain}</p>
            ) : (
              <p className="mt-1.5 text-xs text-slate-500">
                Mailboxes will be provisioned as inbox01@domain, inbox02@domain, etc.
              </p>
            )}
          </div>

          <div>
            <span className="block text-sm font-medium text-slate-700 mb-1.5">
              Mailbox provider
            </span>
            <div className="grid grid-cols-2 gap-3">
              {(['GOOGLE', 'MICROSOFT'] as const).map((option) => {
                const selected = provider === option;
                return (
                  <button
                    key={option}
                    type="button"
                    onClick={() => handleFieldChangeResetKey(() => setProvider(option))}
                    className={`px-4 py-3 text-left border rounded-md transition-colors cursor-pointer ${
                      selected
                        ? 'border-blue-600 bg-blue-50/60 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-sm font-semibold">
                      {option === 'GOOGLE' ? 'Google Workspace' : 'Microsoft 365'}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500">
                      {option === 'GOOGLE'
                        ? 'Pre-warmed Gmail / Workspace'
                        : 'Pre-warmed Exchange Online'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor="order-count" className="block text-sm font-medium text-slate-700 mb-1.5">
              Mailbox count (1–50)
            </label>
            <input
              id="order-count"
              type="number"
              min={1}
              max={50}
              step={1}
              value={mailboxCount}
              onChange={(e) =>
                handleFieldChangeResetKey(() => {
                  setMailboxCount(e.target.value);
                  setFieldErrors((prev) => ({ ...prev, mailboxCount: undefined }));
                })
              }
              className="w-40 h-10 px-3 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
            {fieldErrors.mailboxCount && (
              <p className="mt-1.5 text-xs text-red-600">{fieldErrors.mailboxCount}</p>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-4 text-xs text-slate-500">
            <div className="truncate">
              <span>Idempotency Key: </span>
              <span className="font-mono text-slate-700">{idempotencyKey}</span>
            </div>
            <button
              type="button"
              onClick={() => setIdempotencyKey(createIdempotencyKey())}
              className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>New key</span>
            </button>
          </div>

          {submitError && (
            <div
              role="alert"
              className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md"
            >
              {submitError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              {submitting ? 'Submitting Order...' : 'Place Order'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
