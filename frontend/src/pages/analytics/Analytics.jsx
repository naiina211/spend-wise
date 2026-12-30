import { lazy, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download, RefreshCw } from "lucide-react";
import { exportReport, fetchCategoryBreakdown, fetchIncomeVsExpense, fetchInsights, fetchMonthlyComparison, fetchSavingsTrend, fetchWeeklyTrend } from "@/api/analytics";
import { Alert } from "@/components/ui/Alert";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Segmented } from "@/components/ui/Segmented";
import { Skeleton } from "@/components/ui/Skeleton";
import { InsightsCard } from "@/components/InsightsCard";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { useFetch } from "@/hooks/useFetch";
import { fromCents, percentOf, sumCents, toCents } from "@/utils/cents";
import { todayIn } from "@/utils/dates";
import { saveBlob } from "@/utils/download";
import { formatDate, formatMonth, formatMonthShort, formatMoney, formatPercent, formatShortDate } from "@/utils/format";
import { ChartCard } from "./ChartCard";
import { PredictionCard } from "./PredictionCard";
import { parseRange, PRESETS, rangeToParams, validateCustom } from "./range";

// All the charts live in one module, so the charting library downloads once, and only on this page.
const chart = (name) => lazy(() => import("./charts").then((m) => ({ default: m[name] })));
const IncomeExpenseChart = chart("IncomeExpenseChart");
const CategoryDonut = chart("CategoryDonut");
const WeeklyChart = chart("WeeklyChart");
const SavingsChart = chart("SavingsChart");

function Kpi({ label, value, hint, tone = "text-ink" }) {
  return (
    <Card className="p-5">
      <p className="text-[13px] font-medium text-ink-soft">{label}</p>
      <p className={`figure mt-2 text-[28px] font-semibold leading-none ${tone}`}>{value}</p>
      <p className="mt-3 text-[13px] text-ink-faint">{hint}</p>
    </Card>
  );
}

function Totals({ query, currency }) {
  const { data, loading, error } = query;
  if (loading && !data) return <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[118px]" />)}</div>;
  if (error || !data) return null;                      // the chart card below explains the failure
  const income = sumCents(data.results.map((r) => r.income));
  const spending = sumCents(data.results.map((r) => r.expenses));
  const saved = income - spending;
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <Kpi label="Income" value={formatMoney(fromCents(income), currency)} hint="In this period" />
      <Kpi label="Spending" value={formatMoney(fromCents(spending), currency)} hint="In this period" />
      <Kpi label="Saved" value={formatMoney(fromCents(saved), currency)} tone={saved < 0n ? "text-danger" : "text-ink"}
        hint={income === 0n ? "Add income to see your savings rate" : `${formatPercent(percentOf(saved, income))} of income`} />
    </div>
  );
}

function MonthOverMonth({ rows, currency }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-[13px] text-ink-soft">
          <th scope="col" className="py-2 font-medium">Month</th>
          <th scope="col" className="py-2 text-right font-medium">Spent</th>
          <th scope="col" className="py-2 text-right font-medium">Change</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {rows.map((r) => {
          const up = r.change_amount !== null && toCents(r.change_amount) > 0n;
          const down = r.change_amount !== null && toCents(r.change_amount) < 0n;
          return (
            <tr key={r.month}>
              <td className="py-2.5 text-ink">{formatMonth(r.month)}</td>
              <td className="figure py-2.5 text-right text-ink">{formatMoney(r.expenses, currency)}</td>
              <td className="py-2.5 text-right">
                {r.change_amount === null ? <span className="text-ink-faint">–</span> : (
                  <span className="inline-flex items-center justify-end gap-2">
                    <span className="figure text-[13px] text-ink-soft">{formatMoney(r.change_amount, currency, { signed: true })}</span>
                    {r.change_percent !== null && <Badge tone={up ? "warning" : down ? "positive" : "neutral"}>{formatPercent(r.change_percent, { signed: true })}</Badge>}
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CategoryList({ rows, currency }) {
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.category.id} className="flex items-center justify-between gap-3 text-sm">
          <span className="flex min-w-0 items-center gap-2.5 text-ink"><span className="size-2.5 shrink-0 rounded-full" style={{ background: r.category.color }} aria-hidden="true" /><span className="truncate">{r.category.name}</span></span>
          <span className="figure shrink-0 text-ink">{formatMoney(r.total, currency)} <span className="ml-1 text-[13px] text-ink-faint">{formatPercent(r.percent)}</span></span>
        </li>
      ))}
    </ul>
  );
}

export default function Analytics() {
  const { user } = useAuth();
  const toast = useToast();
  const currency = user.profile.currency;
  const today = todayIn(user.profile.timezone);

  const [params, setParams] = useSearchParams();
  const range = useMemo(() => parseRange(params, today), [params, today]);
  const key = [range.from, range.to];

  const incomeExpense = useFetch(({ signal }) => fetchIncomeVsExpense(range, { signal }), key);
  const categories = useFetch(({ signal }) => fetchCategoryBreakdown(range, { signal }), key);
  const weekly = useFetch(({ signal }) => fetchWeeklyTrend(range, { signal }), key);
  const monthly = useFetch(({ signal }) => fetchMonthlyComparison(range, { signal }), key);
  const savings = useFetch(({ signal }) => fetchSavingsTrend(range, { signal }), key);
  const insightsMonth = range.to.slice(0, 7);
  const insights = useFetch(({ signal }) => fetchInsights(insightsMonth, { signal }), [insightsMonth]);

  // ---- period controls ----
  const choosePreset = (preset) => setParams(rangeToParams({ preset, from: range.from, to: range.to }));
  const [draft, setDraft] = useState({ from: range.from, to: range.to });
  const [customError, setCustomError] = useState("");
  useEffect(() => { setDraft({ from: range.from, to: range.to }); setCustomError(""); }, [range.from, range.to]);
  function changeCustom(field, value) {
    const next = { ...draft, [field]: value };
    setDraft(next);
    const problem = validateCustom(next.from, next.to);
    setCustomError(problem);
    if (!problem) setParams(rangeToParams({ preset: "custom", ...next }));   // only valid periods reach the API
  }

  const [exporting, setExporting] = useState(false);
  async function onExport() {
    setExporting(true);
    try {
      const { blob, filename } = await exportReport(range);
      saveBlob(blob, filename);
      toast.success("Your report is downloading");
    } catch (err) {
      toast.error(err.message);
    } finally {
      setExporting(false);
    }
  }

  const allZero = (rows, fields) => rows.every((r) => fields.every((f) => toCents(r[f]) === 0n));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-3">
          <Segmented legend="Period" hideLegend name="analytics-period" value={range.preset} onChange={choosePreset} options={PRESETS} />
          {range.preset === "custom" && (
            <div className="grid max-w-md grid-cols-2 gap-3">
              <Input label="From" type="date" value={draft.from} max={draft.to || undefined} onChange={(e) => changeCustom("from", e.target.value)} />
              <Input label="To" type="date" value={draft.to} min={draft.from || undefined} onChange={(e) => changeCustom("to", e.target.value)} />
              {customError && <p className="col-span-2 text-[13px] text-danger" role="alert">{customError}</p>}
            </div>
          )}
        </div>
        <Button variant="secondary" onClick={onExport} loading={exporting}><Download className="size-4" aria-hidden="true" />Export report</Button>
      </div>
      <p className="-mt-2 text-sm text-ink-soft">Showing {formatDate(range.from)} to {formatDate(range.to)}. The first and last months count only the days inside this period.</p>

      <Totals query={incomeExpense} currency={currency} />

      {insights.error ? (
        <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={insights.reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{insights.error.message}</Alert>
      ) : insights.data ? (
        <InsightsCard insights={insights.data.results} subtitle={`For ${formatMonth(insightsMonth)}`} />
      ) : <Skeleton className="h-28" />}

      <div className="grid gap-4 xl:grid-cols-2">
        <ChartCard className="xl:col-span-2" title="Income and spending" description="Month by month." query={incomeExpense}
          isEmpty={(d) => allZero(d.results, ["income", "expenses"])}
          table={{ columns: ["Month", "Income", "Spending", "Saved"], rows: (d) => d.results.map((r) => [formatMonth(r.month), formatMoney(r.income, currency), formatMoney(r.expenses, currency), formatMoney(r.savings, currency)]) }}>
          {(d) => <IncomeExpenseChart rows={d.results} currency={currency} />}
        </ChartCard>

        <ChartCard title="Spending by category" description="Largest first." query={categories} isEmpty={(d) => d.results.length === 0}>
          {(d) => (
            <div className="grid gap-5 sm:grid-cols-[200px_1fr] sm:items-center">
              <CategoryDonut rows={d.results} total={d.total} currency={currency} />
              <CategoryList rows={d.results} currency={currency} />
            </div>
          )}
        </ChartCard>

        <ChartCard title="Month over month" description="How spending changed from the month before." query={monthly} isEmpty={(d) => allZero(d.results, ["expenses"])}>
          {(d) => <MonthOverMonth rows={d.results} currency={currency} />}
        </ChartCard>

        <ChartCard title="Weekly spending" description="Weeks start on Monday." query={weekly} isEmpty={(d) => allZero(d.results, ["expenses"])}
          table={{ columns: ["Week starting", "Spent"], rows: (d) => d.results.map((r) => [formatShortDate(r.week_start), formatMoney(r.expenses, currency)]) }}>
          {(d) => <WeeklyChart rows={d.results} currency={currency} />}
        </ChartCard>

        <ChartCard title="Savings" description="Income minus spending, with a running total." query={savings} isEmpty={(d) => allZero(d.results, ["income", "expenses"])}
          table={{ columns: ["Month", "Saved", "Rate", "Running total"], rows: (d) => d.results.map((r) => [formatMonthShort(r.month), formatMoney(r.savings, currency), formatPercent(r.savings_percent), formatMoney(r.cumulative_savings, currency)]) }}>
          {(d) => <SavingsChart rows={d.results} currency={currency} />}
        </ChartCard>

        <PredictionCard className="xl:col-span-2" currency={currency} />
      </div>
    </div>
  );
}
