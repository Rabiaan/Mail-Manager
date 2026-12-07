import { useState, type FormEvent } from 'react';
import { Lock, Mail } from 'lucide-react';
import { apiClient, ApiClientError } from '../lib/api-client';
import type { UserDto } from '../types/api';

interface LoginViewProps {
  onAuthenticated: (session: { user: UserDto; token: string }) => void;
}

const SHOW_DEV_ACCOUNTS = import.meta.env.DEV;

const DEV_ACCOUNTS = [
  {
    label: 'Customer 1 — Acme Corp',
    email: 'customer1@acme.test',
    password: 'CustomerPass123!',
    role: 'CUSTOMER',
  },
  {
    label: 'Customer 2 — Globex Inc',
    email: 'customer2@globex.test',
    password: 'CustomerPass123!',
    role: 'CUSTOMER',
  },
  {
    label: 'Operations Admin',
    email: 'admin@mailboxops.test',
    password: 'AdminPass123!',
    role: 'ADMIN',
  },
] as const;

export function LoginView({ onAuthenticated }: LoginViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submitCredentials(targetEmail: string, targetPassword: string) {
    setError(null);
    setSubmitting(true);
    try {
      const session = await apiClient.login(targetEmail, targetPassword);
      onAuthenticated(session);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Unable to sign in right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim() || !password) {
      setError('Enter both email and password.');
      return;
    }
    void submitCredentials(email.trim(), password);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center px-6 py-12">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-8">
          <p className="text-xs font-medium text-slate-500">Internal Provisioning Console</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Mailbox Order Manager
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Sign in with a customer or administrator account to manage pre-warmed Google Workspace and Microsoft 365 mailbox orders.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-6">
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="login-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                Email address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.test"
                  className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-md"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 px-4 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              {submitting ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          {SHOW_DEV_ACCOUNTS && (
            <div className="mt-6 pt-5 border-t border-slate-200">
              <p className="text-xs font-medium text-slate-500 mb-3">
                Seeded development accounts
              </p>
              <div className="space-y-2">
                {DEV_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword(acc.password);
                      void submitCredentials(acc.email, acc.password);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left border border-slate-200 hover:border-slate-300 hover:bg-slate-50 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <div>
                      <div className="text-sm font-medium text-slate-900">{acc.label}</div>
                      <div className="text-xs font-mono text-slate-500">{acc.email}</div>
                    </div>
                    <span className="text-xs font-medium text-blue-600 whitespace-nowrap shrink-0">
                      Sign in
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
