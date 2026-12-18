import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, LogOut, Settings } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { displayName, initials } from "@/utils/format";

export function UserMenu() {
  const { user, signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => { if (!root.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button ref={button} type="button" onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open}
        aria-label={`Account menu for ${displayName(user)}`}
        className="flex h-10 items-center gap-2 rounded-lg pl-1 pr-2 hover:bg-surface-muted">
        <span className="grid size-8 place-items-center rounded-full bg-brand-600 text-xs font-semibold text-white">{initials(user)}</span>
        <ChevronDown className="size-4 text-ink-faint" aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-40 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-pop">
          <div className="px-3 py-2.5">
            <p className="truncate text-sm font-medium text-ink">{displayName(user)}</p>
            <p className="truncate text-[13px] text-ink-faint">{user?.email}</p>
          </div>
          <div className="my-1 border-t border-line" />
          <Link role="menuitem" to="/settings" onClick={() => setOpen(false)} className="flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm text-ink-soft hover:bg-surface-muted hover:text-ink">
            <Settings className="size-4" aria-hidden="true" /> Settings
          </Link>
          <button role="menuitem" type="button" onClick={signOut} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-sm text-ink-soft hover:bg-surface-muted hover:text-ink">
            <LogOut className="size-4" aria-hidden="true" /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
