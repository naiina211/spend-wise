import { Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { X } from "lucide-react";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Skeleton } from "@/components/ui/Skeleton";
import { CategoriesProvider } from "@/context/CategoriesContext";
import { useUnreadCount } from "@/hooks/useUnreadCount";
import { titleFor } from "@/routes/nav";
import { SidebarContent } from "./Sidebar";
import { Topbar } from "./Topbar";

const KEY = "spendwise-sidebar";
const readCollapsed = () => { try { return localStorage.getItem(KEY) === "collapsed"; } catch { return false; } };

function PageSkeleton() {
  return <div className="space-y-4" aria-busy="true" aria-label="Loading page"><Skeleton className="h-8 w-48" /><Skeleton className="h-40 w-full" /></div>;
}

export default function AppShell() {
  const unread = useUnreadCount();
  const { pathname } = useLocation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [drawer, setDrawer] = useState(false);

  useEffect(() => setDrawer(false), [pathname]);
  useEffect(() => {
    if (!drawer) return undefined;
    const onKey = (e) => e.key === "Escape" && setDrawer(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer]);

  const toggle = () => setCollapsed((c) => {
    try { localStorage.setItem(KEY, c ? "expanded" : "collapsed"); } catch { /* not persisted */ }
    return !c;
  });

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only rounded-lg bg-brand-600 px-4 py-2 text-sm text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50">Skip to content</a>

      <aside className={`fixed inset-y-0 left-0 z-20 hidden border-r border-line bg-surface transition-[width] duration-200 lg:block ${collapsed ? "w-[68px]" : "w-64"}`}>
        <SidebarContent collapsed={collapsed} unread={unread} onToggle={toggle} />
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="absolute inset-0 bg-slate-950/50" onClick={() => setDrawer(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-line bg-surface shadow-pop">
            <button type="button" onClick={() => setDrawer(false)} aria-label="Close navigation" className="absolute right-3 top-3 grid size-9 place-items-center rounded-lg text-ink-soft hover:bg-surface-muted">
              <X className="size-5" aria-hidden="true" />
            </button>
            <SidebarContent unread={unread} onNavigate={() => setDrawer(false)} />
          </aside>
        </div>
      )}

      <div className={`transition-[padding] duration-200 ${collapsed ? "lg:pl-[68px]" : "lg:pl-64"}`}>
        <Topbar title={titleFor(pathname)} unread={unread} onMenu={() => setDrawer(true)} />
        <main id="main" tabIndex={-1} className="mx-auto w-full max-w-[1200px] px-4 py-6 outline-none sm:px-6 lg:px-8">
          <CategoriesProvider>
            <ErrorBoundary key={pathname}>
              <Suspense fallback={<PageSkeleton />}><Outlet /></Suspense>
            </ErrorBoundary>
          </CategoriesProvider>
        </main>
      </div>
    </div>
  );
}
