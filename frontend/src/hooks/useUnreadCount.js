import { useEffect, useState } from "react";
import { fetchUnreadCount } from "@/api/dashboard";
import { onNotificationsChanged } from "@/utils/events";

/** Unread notification count for the sidebar/bell. Refreshes every minute and when the tab regains focus.
 *  Failures are ignored on purpose: a badge is not worth an error message. */
export function useUnreadCount(intervalMs = 60_000) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let active = true;
    const load = () => fetchUnreadCount().then((n) => active && setCount(n)).catch(() => {});
    load();
    const timer = setInterval(load, intervalMs);
    window.addEventListener("focus", load);
    const off = onNotificationsChanged(load);   // a page just did something that may have created or read alerts
    return () => { active = false; clearInterval(timer); window.removeEventListener("focus", load); off(); };
  }, [intervalMs]);
  return count;
}
