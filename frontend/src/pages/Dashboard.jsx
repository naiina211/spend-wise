import { Link } from "react-router-dom";
import { CircleAlert, CircleCheck, Inbox, Lightbulb, RefreshCw, TriangleAlert } from "lucide-react";
import { fetchDashboard } from "@/api/dashboard";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { Skeleton } from "@/components/ui/Skeleton";
import { useFetch } from "@/hooks/useFetch";
import { formatMoney, formatMonth, formatMonthName, formatPercent } from "@/utils/format";

const TONE_TEXT = { positive: "text-positive", warning: "text-warning", neutral: "text-ink-faint" };

function Kpi({ label, value, footer, tone = "neutral" }) {
  return (
    <Card className="p-5">
      <p className="text-[13px] font-medium text-ink-soft">{label}</p>
      <p className="figure mt-2 text-[28px] font-semibold leading-none text-ink">{value}</p>
      <p className={`mt-3 text-[13px] ${TONE_TEXT[tone]}`}>{footer}</p>
    </Card>
  );
}

/** "+20% vs February". `upIsGood` decides the colour: more income is good, more spending is not. */
function versus(block, previousMonth, upIsGood) {
  const prev = formatMonthName(previousMonth);
  const change = block.change_percent;
  if (change === null) return { text: `Nothing to compare in ${prev}`, tone: "neutral" };
  if (change === 0) return { text: `Same as ${prev}`, tone: "neutral" };
  const good = (change > 0) === upIsGood;
  return { text: `${formatPercent(change, { signed: true })} vs ${prev}`, tone: good ? "positive" : "warning" };
}

const SEVERITY = {
  danger: { icon: CircleAlert, color: "text-danger" },
  warning: { icon: TriangleAlert, color: "text-warning" },
  positive: { icon: CircleCheck, color: "text-positive" },
  info: { icon: Lightbulb, color: "text-ink-faint" },
};
const BUDGET = {
  ok: { label: "On track", tone: "positive", bar: "brand" },
  warning: { label: "Close to the limit", tone: "warning", bar: "warning" },
  exceeded: { label: "Over budget", tone: "danger", bar: "danger" },
};

function BudgetCard({ budget, currency }) {
  const overall = budget.overall;
  if (!overall) {
    return (
      <Card className="p-5">
        <h2 className="text-sm font-semibold text-ink">Monthly budget</h2>
        <p className="mt-2 text-sm text-ink-soft">Set a monthly limit and this card will show how much of it you've used.</p>
        <Link to="/budgets" className={buttonClass({ variant: "secondary", size: "sm", className: "mt-4" })}>Set a budget</Link>
      </Card>
    );
  }
  const s = BUDGET[overall.status];
  const left = Number(overall.remaining) >= 0;
  const flagged = budget.categories_exceeded + budget.categories_at_risk;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink">Monthly budget</h2>
        <Badge tone={s.tone}>{s.label}</Badge>
      </div>
      <p className="figure mt-3 text-2xl font-semibold text-ink">{formatMoney(overall.spent, undefined, {})}</p>
      <p className="text-[13px] text-ink-soft">of {formatMoney(overall.amount)} ({formatPercent(overall.percent_used)} used)</p>
      <div className="mt-4"><ProgressBar value={overall.percent_used} tone={s.bar} label="Monthly budget used" /></div>
      <p className="mt-3 text-[13px] text-ink-soft">
        {left ? `${formatMoney(overall.remaining)} left this month` : `${formatMoney(String(Math.abs(Number(overall.remaining))))} over the limit`}
      </p>
      {flagged > 0 && (
        <p className="mt-1 text-[13px] text-warning">{flagged} category {flagged === 1 ? "budget needs" : "budgets need"} attention.</p>
      )}
    </Card>
  );
}

function Insights({ insights }) {
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold text-ink">What stands out</h2>
      {insights.length === 0 ? (
        <p className="mt-2 text-sm text-ink-soft">Add a few transactions and we'll point out patterns here.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {insights.map((item) => {
            const { icon: Icon, color } = SEVERITY[item.severity] ?? SEVERITY.info;
            return (
              <li key={item.id} className="flex items-start gap-3">
                <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} aria-hidden="true" />
                <p className="text-sm text-ink">{item.message}</p>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading your dashboard">
      <Skeleton className="h-12 w-56" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[124px]" />)}</div>
      <div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-56" /><Skeleton className="h-56 lg:col-span-2" /></div>
    </div>
  );
}

export default function Dashboard() {
  const { data, error, loading, reload } = useFetch(fetchDashboard, []);

  if (loading && !data) return <DashboardSkeleton />;
  if (error) {
    return <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{error.message}</Alert>;
  }

  const { currency, comparison: cmp } = data;
  const income = versus(cmp.income, cmp.previous_month, true);
  const spending = versus(cmp.expenses, cmp.previous_month, false);
  const rate = data.savings_percent;
  const savings = rate === null
    ? { text: "Add income to see your savings rate", tone: "neutral" }
    : rate < 0 ? { text: "You spent more than you earned", tone: "warning" } : { text: "of your income saved", tone: "neutral" };
  const empty = Number(data.income) === 0 && Number(data.expenses) === 0 && data.recent_transactions.length === 0;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-ink">{formatMonth(data.month)}</h2>
        <p className="mt-0.5 text-sm text-ink-soft">Income and spending, compared with {formatMonthName(cmp.previous_month)}.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Income" value={formatMoney(data.income, currency)} footer={income.text} tone={income.tone} />
        <Kpi label="Spending" value={formatMoney(data.expenses, currency)} footer={spending.text} tone={spending.tone} />
        <Kpi label="Balance" value={formatMoney(data.balance, currency)} footer="Income minus spending" />
        <Kpi label="Savings rate" value={formatPercent(rate)} footer={savings.text} tone={savings.tone} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <BudgetCard budget={data.budget} currency={currency} />
        <div className="lg:col-span-2">
          {empty ? (
            <Card>
              <EmptyState icon={Inbox} title={`Nothing recorded in ${formatMonth(data.month)}`}
                description="Add your first transaction and your numbers and spending patterns will appear here.">
                <Link to="/transactions" className={buttonClass()}>Add a transaction</Link>
              </EmptyState>
            </Card>
          ) : <Insights insights={data.insights} />}
        </div>
      </div>
    </div>
  );
}
