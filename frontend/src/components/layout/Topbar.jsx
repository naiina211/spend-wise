import { Link } from "react-router-dom";
import { Bell, Menu, Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";
import { UserMenu } from "./UserMenu";

const THEME = {
  light: { icon: Sun, label: "Light theme. Switch to dark" },
  dark: { icon: Moon, label: "Dark theme. Switch to match system" },
  system: { icon: Monitor, label: "System theme. Switch to light" },
};

const iconButton = "relative grid size-10 place-items-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-ink";

export function Topbar({ title, unread, onMenu }) {
  const { theme, cycle } = useTheme();
  const ThemeIcon = THEME[theme].icon;
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-line bg-canvas/90 px-4 backdrop-blur sm:px-6 lg:px-8">
      <button type="button" onClick={onMenu} aria-label="Open navigation" className={`${iconButton} -ml-2 lg:hidden`}>
        <Menu className="size-5" aria-hidden="true" />
      </button>
      <h1 className="truncate text-lg font-semibold tracking-tight text-ink">{title}</h1>
      <div className="ml-auto flex items-center gap-1">
        <button type="button" onClick={cycle} aria-label={THEME[theme].label} title={THEME[theme].label} className={iconButton}>
          <ThemeIcon className="size-[18px]" aria-hidden="true" />
        </button>
        <Link to="/notifications" aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"} className={iconButton}>
          <Bell className="size-[18px]" aria-hidden="true" />
          {unread > 0 && <span className="absolute right-2 top-2 size-2 rounded-full bg-brand-600 ring-2 ring-canvas" aria-hidden="true" />}
        </Link>
        <UserMenu />
      </div>
    </header>
  );
}
