import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Bell, CheckCheck, CircleAlert, FileText, RefreshCw, Repeat, TriangleAlert, Trophy } from "lucide-react";
import { fetchUnreadCount } from "@/api/dashboard";
import { listNotifications, markAllNotificationsRead, markNotificationRead } from "@/api/notifications";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { Segmented } from "@/components/ui/Segmented";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useFetch } from "@/hooks/useFetch";
import { dateInTimezone, todayIn } from "@/utils/dates";
import { notifyNotificationsChanged } from "@/utils/events";
import { formatDate } from "@/utils/format";
import { timeAgo } from "@/utils/time";

const PAGE_SIZE = 20;
const STYLE = {
  budget_warning: { icon: TriangleAlert, color: "text-warning bg-warning-soft" },
  budget_exceeded: { icon: CircleAlert, color: "text-danger bg-danger-soft" },
  recurring_generated: { icon: Repeat, color: "text-brand-text bg-brand-soft" },
  monthly_summary: { icon: FileText, color: "text-ink-soft bg-surface-muted" },
  goal_completed: { icon: Trophy, color: "text-positive bg-positive-soft" },
};

/** Where "View" takes you for each kind of notification. */
export function destinationFor(n) {
  switch (n.type) {
    case "budget_warning":
    case "budget_exceeded": return { to: `/budgets${n.metadata?.month ? `?month=${n.metadata.month}` : ""}`, label: "View budget" };
    case "recurring_generated": return { to: "/recurring", label: "View recurring payments" };
    case "goal_completed": return { to: "/goals", label: "View goal" };
    case "monthly_summary": return { to: "/analytics", label: "See analytics" };
    default: return null;
  }
}

/** Group by the user's own calendar day: Today, Yesterday, then dated headings. */
export function groupByDay(items, timeZone, now = new Date()) {
  const today = todayIn(timeZone, now);
  const yesterday = todayIn(timeZone, new Date(now.getTime() - 86_400_000));
  const groups = [];
  items.forEach((n) => {
    const day = dateInTimezone(n.created_at, timeZone);
    const label = day === today ? "Today" : day === yesterday ? "Yesterday" : formatDate(day);
    const last = groups.at(-1);
    if (last?.label === label) last.items.push(n); else groups.push({ label, items: [n] });
  });
  return groups;
}

function Item({ n, onRead, timeZone }) {
  const { icon: Icon, color } = STYLE[n.type] ?? STYLE.monthly_summary;
  const dest = destinationFor(n);
  return (
    <li className="flex gap-4 px-5 py-4">
      <span className={`grid size-9 shrink-0 place-items-center rounded-full ${color}`}><Icon className="size-[18px]" aria-hidden="true" /></span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className={`text-sm ${n.is_read ? "font-medium text-ink-soft" : "font-semibold text-ink"}`}>
            {n.title}
            {!n.is_read && <><span className="ml-2 inline-block size-2 rounded-full bg-brand-600 align-middle" aria-hidden="true" /><span className="sr-only"> (unread)</span></>}
          </p>
          <time dateTime={n.created_at} title={new Date(n.created_at).toLocaleString(undefined, { timeZone })} className="shrink-0 text-[13px] text-ink-faint">{timeAgo(n.created_at, undefined, timeZone)}</time>
        </div>
        <p className="mt-0.5 text-sm text-ink-soft">{n.message}</p>
        <div className="mt-2 flex items-center gap-4 text-[13px]">
          {dest && <Link to={dest.to} onClick={() => !n.is_read && onRead(n)} className="font-medium text-brand-text hover:underline">{dest.label}</Link>}
          {!n.is_read && <button type="button" onClick={() => onRead(n)} aria-label={`Mark "${n.title}" as read`} className="text-ink-soft hover:text-ink">Mark as read</button>}
        </div>
      </div>
    </li>
  );
}

export default function Notifications() {
  const { user } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const unreadOnly = params.get("filter") === "unread";
  const pageNumber = Number(params.get("page"));
  const page = Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;

  const { data, error, loading, reload, mutate } = useFetch(
    ({ signal }) => listNotifications({ ...(unreadOnly ? { is_read: false } : {}), ...(page > 1 ? { page } : {}) }, { signal }), [unreadOnly, page]);
  const unread = useFetch(fetchUnreadCount, []);

  const setFilter = (value) => setParams(value === "unread" ? { filter: "unread" } : {}, { replace: true });
  const setPage = (next) => setParams({ ...(unreadOnly ? { filter: "unread" } : {}), ...(next > 1 ? { page: String(next) } : {}) });

  async function markRead(n) {
    // Show it as read immediately; if the server disagrees, put things back and say so.
    mutate((d) => unreadOnly ? { ...d, count: d.count - 1, results: d.results.filter((x) => x.id !== n.id) }
      : { ...d, results: d.results.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)) });
    try {
      await markNotificationRead(n.id);
      unread.reload();
      notifyNotificationsChanged();
    } catch (err) {
      toast.error(err.message);
      reload();
    }
  }

  async function markAll() {
    try {
      await markAllNotificationsRead();
      toast.success("All caught up");
      reload();
      unread.reload();
      notifyNotificationsChanged();
    } catch (err) {
      toast.error(err.message);
    }
  }

  const groups = useMemo(() => (data ? groupByDay(data.results, user.profile.timezone) : []), [data, user.profile.timezone]);
  const unreadCount = unread.data ?? 0;

  let body;
  if (loading && !data) {
    body = <div className="space-y-3 p-5" aria-busy="true" aria-label="Loading notifications">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div>;
  } else if (error) {
    body = <div className="p-4"><Alert tone="error" action={<Button size="sm" variant="secondary" onClick={reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{error.message}</Alert></div>;
  } else if (data.count === 0) {
    body = unreadOnly
      ? <EmptyState icon={CheckCheck} title="Nothing unread" description="You've read everything. New alerts will show up here."><Button variant="secondary" onClick={() => setFilter("all")}>Show all notifications</Button></EmptyState>
      : <EmptyState icon={Bell} title="You're all caught up" description="Budget alerts, goal milestones, recurring payments and monthly summaries will appear here." />;
  } else {
    body = (
      <div className={`transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading || undefined}>
        {groups.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <h2 className="border-b border-line bg-surface-muted/60 px-5 py-2 text-[13px] font-semibold text-ink-soft">{g.label}</h2>
            <ul className="divide-y divide-line">{g.items.map((n) => <Item timeZone={user.profile.timezone} key={n.id} n={n} onRead={markRead} />)}</ul>
          </section>
        ))}
        <Pagination page={page} pageSize={PAGE_SIZE} count={data.count} onPage={setPage} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Segmented legend="Show" hideLegend name="notification-filter" value={unreadOnly ? "unread" : "all"} onChange={setFilter}
            options={[{ value: "all", label: "All" }, { value: "unread", label: "Unread" }]} />
          <p className="text-sm text-ink-soft" aria-live="polite">{unreadCount === 0 ? "No unread notifications" : `${unreadCount} unread`}</p>
        </div>
        <Button variant="secondary" onClick={markAll} disabled={unreadCount === 0}><CheckCheck className="size-4" aria-hidden="true" />Mark all as read</Button>
      </div>
      <Card className="overflow-hidden">{body}</Card>
    </div>
  );
}
