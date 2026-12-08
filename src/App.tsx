import { useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Plus,
  ShieldCheck,
} from 'lucide-react';
import { AdminOrdersView } from './client/components/AdminOrdersView';
import { CreateOrderView } from './client/components/CreateOrderView';
import { CustomerDashboardView } from './client/components/CustomerDashboardView';
import { LoginView } from './client/components/LoginView';
import { PageTransition } from './client/components/MotionPrimitives';
import { OrderDetailView } from './client/components/OrderDetailView';
import { apiClient } from './client/lib/api-client';
import type { UserDto } from './client/types/api';
import { SPRING } from './lib/motion';

type ActiveRoute =
  | { view: 'dashboard' }
  | { view: 'orders' }
  | { view: 'new-order' }
  | { view: 'order-detail'; orderId: string; replayNotice?: boolean }
  | { view: 'admin-orders' };

function SidebarNavButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.98 }}
      className={`relative w-full flex items-center px-3 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
        active
          ? 'text-slate-900'
          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
      }`}
    >
      {active && (
        <motion.span
          layoutId="sidebar-active-pill"
          className="absolute inset-0 rounded-md bg-slate-100"
          transition={SPRING.pill}
        />
      )}
      <span className="relative z-10 inline-flex items-center gap-2.5">
        {icon}
        <span className="whitespace-nowrap">{label}</span>
      </span>
    </motion.button>
  );
}

export default function App() {
  const [session, setSession] = useState<{ user: UserDto; token: string } | null>(null);
  const [route, setRoute] = useState<ActiveRoute>({ view: 'dashboard' });
  const [direction, setDirection] = useState(0);

  function navigate(next: ActiveRoute, nextDirection = 0) {
    setDirection(nextDirection);
    setRoute(next);
  }

  function handleAuthenticated(nextSession: { user: UserDto; token: string }) {
    setSession(nextSession);
    setRoute(
      nextSession.user.role === 'ADMIN'
        ? { view: 'admin-orders' }
        : { view: 'dashboard' },
    );
  }

  async function handleSignOut() {
    if (session) {
      try {
        await apiClient.logout(session.token);
      } catch {
        // Ignore network errors during client session clear.
      }
    }
    setSession(null);
    setRoute({ view: 'dashboard' });
    setDirection(0);
  }

  if (!session) {
    return <LoginView onAuthenticated={handleAuthenticated} />;
  }

  const isAdmin = session.user.role === 'ADMIN';

  const breadcrumbTitle = (() => {
    switch (route.view) {
      case 'dashboard':
        return 'Dashboard';
      case 'orders':
        return 'Orders';
      case 'new-order':
        return 'Orders / New Order';
      case 'order-detail':
        return isAdmin ? 'Admin / Order Details' : 'Orders / Order Details';
      case 'admin-orders':
        return 'Admin / All Orders';
    }
  })();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-white border-b md:border-b-0 md:border-r border-slate-200 flex flex-col shrink-0">
        <div className="px-5 h-16 border-b border-slate-200 flex items-center">
          <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Mailbox Order Manager
          </span>
        </div>

        <nav aria-label="Workspace navigation" className="p-3 space-y-1 flex-1">
          {isAdmin ? (
            <SidebarNavButton
              active={route.view === 'admin-orders' || route.view === 'order-detail'}
              onClick={() => navigate({ view: 'admin-orders' })}
              icon={<ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />}
              label="All Orders"
            />
          ) : (
            <>
              <SidebarNavButton
                active={route.view === 'dashboard'}
                onClick={() => navigate({ view: 'dashboard' })}
                icon={<LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />}
                label="Dashboard"
              />

              <SidebarNavButton
                active={route.view === 'orders' || route.view === 'order-detail'}
                onClick={() => navigate({ view: 'orders' })}
                icon={<ListOrdered className="h-4 w-4 shrink-0" aria-hidden="true" />}
                label="Orders"
              />

              <SidebarNavButton
                active={route.view === 'new-order'}
                onClick={() => navigate({ view: 'new-order' })}
                icon={<Plus className="h-4 w-4 shrink-0" aria-hidden="true" />}
                label="New Order"
              />
            </>
          )}
        </nav>

        <div className="p-4 border-t border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 truncate">
              {session.user.name}
            </div>
            <div className="text-xs text-slate-500 truncate">
              {session.user.role} · {session.user.email}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            title="Sign out"
            aria-label="Sign out"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md shrink-0 cursor-pointer"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6">
          <h1 className="text-sm font-medium text-slate-700 truncate">
            {breadcrumbTitle}
          </h1>

          {!isAdmin && route.view !== 'new-order' && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate({ view: 'new-order' })}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>New Order</span>
            </motion.button>
          )}
        </header>

        <main className="flex-1 p-6 max-w-[1200px] w-full mx-auto">
          <AnimatePresence mode="wait" initial={false}>
            <PageTransition
              key={route.view === 'order-detail' ? `order-detail:${route.orderId}` : route.view}
              direction={direction}
            >
              {route.view === 'dashboard' && !isAdmin && (
                <CustomerDashboardView
                  token={session.token}
                  mode="dashboard"
                  onCreateOrder={() => navigate({ view: 'new-order' })}
                  onViewAllOrders={() => navigate({ view: 'orders' })}
                  onSelectOrder={(orderId) =>
                    navigate({ view: 'order-detail', orderId }, 1)
                  }
                />
              )}

              {route.view === 'orders' && !isAdmin && (
                <CustomerDashboardView
                  token={session.token}
                  mode="orders"
                  onCreateOrder={() => navigate({ view: 'new-order' })}
                  onViewAllOrders={() => navigate({ view: 'orders' })}
                  onSelectOrder={(orderId) =>
                    navigate({ view: 'order-detail', orderId }, 1)
                  }
                />
              )}

              {route.view === 'new-order' && !isAdmin && (
                <CreateOrderView
                  token={session.token}
                  onBack={() => navigate({ view: 'orders' }, -1)}
                  onOrderCreated={(order, idempotentReplay) =>
                    navigate(
                      {
                        view: 'order-detail',
                        orderId: order.id,
                        replayNotice: idempotentReplay,
                      },
                      1,
                    )
                  }
                />
              )}

              {route.view === 'admin-orders' && isAdmin && (
                <AdminOrdersView
                  token={session.token}
                  onSelectOrder={(orderId) =>
                    navigate({ view: 'order-detail', orderId }, 1)
                  }
                />
              )}

              {route.view === 'order-detail' && (
                <OrderDetailView
                  token={session.token}
                  orderId={route.orderId}
                  userRole={session.user.role}
                  replayNotice={route.replayNotice}
                  onBack={() =>
                    navigate({ view: isAdmin ? 'admin-orders' : 'orders' }, -1)
                  }
                />
              )}
            </PageTransition>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
