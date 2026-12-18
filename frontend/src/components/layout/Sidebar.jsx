import { NavLink } from "react-router-dom";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Logo } from "@/components/ui/Logo";
import { NAV } from "@/routes/nav";

const link = (collapsed) => ({ isActive }) =>
  `group relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${collapsed ? "justify-center px-0" : ""} ${
    isActive ? "bg-brand-soft text-brand-text" : "text-ink-soft hover:bg-surface-muted hover:text-ink"}`;

export function SidebarContent({ collapsed = false, unread = 0, onToggle, onNavigate }) {
  return (
    <div className="flex h-full flex-col">
      <div className={`flex h-16 shrink-0 items-center ${collapsed ? "justify-center" : "px-5"}`}>
        <Logo showName={!collapsed} />
      </div>

      <nav aria-label="Main" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
        {NAV.map(({ to, label, icon: Icon, end }) => {
          const badge = to === "/notifications" && unread > 0;
          return (
            <NavLink key={to} to={to} end={end} onClick={onNavigate} className={link(collapsed)} title={collapsed ? label : undefined}
              aria-label={badge ? `${label}, ${unread} unread` : collapsed ? label : undefined}>
              <Icon className="size-[18px] shrink-0" aria-hidden="true" />
              {!collapsed && <span className="truncate">{label}</span>}
              {badge && !collapsed && (
                <span className="ml-auto rounded-full bg-brand-600 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white">{unread > 99 ? "99+" : unread}</span>
              )}
              {badge && collapsed && <span className="absolute right-2 top-2 size-2 rounded-full bg-brand-600 ring-2 ring-surface" aria-hidden="true" />}
            </NavLink>
          );
        })}
      </nav>

      {onToggle && (
        <div className="hidden border-t border-line p-3 lg:block">
          <button type="button" onClick={onToggle} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed}
            className={`flex h-9 w-full items-center gap-3 rounded-lg px-3 text-sm text-ink-faint hover:bg-surface-muted hover:text-ink ${collapsed ? "justify-center px-0" : ""}`}>
            {collapsed ? <PanelLeftOpen className="size-[18px]" aria-hidden="true" /> : <><PanelLeftClose className="size-[18px]" aria-hidden="true" /><span>Collapse</span></>}
          </button>
        </div>
      )}
    </div>
  );
}
