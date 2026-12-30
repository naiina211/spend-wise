import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, ErrorBar, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney, formatMonth, formatPercent } from "@/utils/format";
import { categoryData, COLORS, incomeExpenseData, predictionData, savingsData, weeklyData } from "./chartData";

const AXIS = { tick: { fill: "currentColor", fontSize: 12 }, stroke: "currentColor", strokeOpacity: 0.3 };
const compact = (currency) => new Intl.NumberFormat(undefined, { notation: "compact", style: "currency", currency, maximumFractionDigits: 1 });

/** One tooltip for every chart: a title and one exact-money line per series. */
function MoneyTooltip({ active, payload, currency, lines }) {
  if (!active || !payload?.length) return null;
  const { label, raw } = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[13px] shadow-pop">
      <p className="font-medium text-ink">{label ?? raw.category?.name}</p>
      {lines.filter((l) => !l.optional || (raw[l.field] ?? null) !== null).map((l) => (
        <p key={l.field} className="text-ink-soft">{l.label}: <span className="figure text-ink">{l.format ? l.format(raw) : formatMoney(raw[l.field], currency)}</span></p>
      ))}
    </div>
  );
}

function Frame({ label, height = 280, children }) {
  return <div role="img" aria-label={label} className="text-ink-faint" style={{ height }}><ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer></div>;
}

export function Key({ items }) {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-soft">
      {items.map((i) => <li key={i.label} className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: i.color }} aria-hidden="true" />{i.label}</li>)}
    </ul>
  );
}

export function IncomeExpenseChart({ rows, currency }) {
  const data = incomeExpenseData(rows);
  return (
    <>
      <Frame label="Bar chart of income and spending for each month in the period. The figures are in the table below.">
        <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }} barGap={4}>
          <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.15} />
          <XAxis dataKey="label" {...AXIS} />
          <YAxis tickFormatter={(v) => compact(currency).format(v)} width={60} {...AXIS} />
          <Tooltip cursor={{ fill: "currentColor", fillOpacity: 0.06 }} content={<MoneyTooltip currency={currency} lines={[{ field: "income", label: "Income" }, { field: "expenses", label: "Spending" }]} />} />
          <Bar dataKey="income" fill={COLORS.income} radius={[4, 4, 0, 0]} />
          <Bar dataKey="expenses" fill={COLORS.expenses} radius={[4, 4, 0, 0]} />
        </BarChart>
      </Frame>
      <Key items={[{ label: "Income", color: COLORS.income }, { label: "Spending", color: COLORS.expenses }]} />
    </>
  );
}

export function CategoryDonut({ rows, total, currency }) {
  const data = categoryData(rows);
  return (
    <div className="relative">
      <Frame label="Donut chart of spending by category. The categories and amounts are listed beside it." height={220}>
        <PieChart>
          <Tooltip content={<MoneyTooltip currency={currency} lines={[{ field: "total", label: "Spent" }, { field: "percent", label: "Share", format: (r) => formatPercent(r.percent) }]} />} />
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="62%" outerRadius="92%" paddingAngle={data.length > 1 ? 2 : 0} stroke="none">
            {data.map((d) => <Cell key={d.name} fill={d.color} />)}
          </Pie>
        </PieChart>
      </Frame>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center" aria-hidden="true">
        <div><p className="text-[13px] text-ink-soft">Total spent</p><p className="figure text-lg font-semibold text-ink">{formatMoney(total, currency)}</p></div>
      </div>
    </div>
  );
}

export function WeeklyChart({ rows, currency }) {
  const data = weeklyData(rows);
  return (
    <Frame label="Area chart of spending for each week in the period. The figures are in the table below.">
      <AreaChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
        <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.15} />
        <XAxis dataKey="label" {...AXIS} minTickGap={24} />
        <YAxis tickFormatter={(v) => compact(currency).format(v)} width={60} {...AXIS} />
        <Tooltip content={<MoneyTooltip currency={currency} lines={[{ field: "expenses", label: "Spent that week" }]} />} />
        <Area type="monotone" dataKey="expenses" stroke={COLORS.expenses} strokeWidth={2} fill={COLORS.expenses} fillOpacity={0.12} />
      </AreaChart>
    </Frame>
  );
}

export function SavingsChart({ rows, currency }) {
  const data = savingsData(rows);
  return (
    <>
      <Frame label="Chart of money saved each month, with a line for the running total. The figures are in the table below.">
        <ComposedChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.15} />
          <XAxis dataKey="label" {...AXIS} />
          <YAxis tickFormatter={(v) => compact(currency).format(v)} width={60} {...AXIS} />
          <ReferenceLine y={0} stroke="currentColor" strokeOpacity={0.4} />
          <Tooltip cursor={{ fill: "currentColor", fillOpacity: 0.06 }} content={<MoneyTooltip currency={currency} lines={[
            { field: "savings", label: "Saved this month" }, { field: "savings_percent", label: "Savings rate", format: (r) => formatPercent(r.savings_percent) },
            { field: "cumulative_savings", label: "Saved so far" }]} />} />
          <Bar dataKey="savings" radius={[4, 4, 0, 0]}>{data.map((d) => <Cell key={d.label} fill={d.savings < 0 ? COLORS.negative : COLORS.positive} />)}</Bar>
          <Line type="monotone" dataKey="cumulative" stroke={COLORS.line} strokeWidth={2} dot={{ r: 3 }} />
        </ComposedChart>
      </Frame>
      <Key items={[{ label: "Saved each month", color: COLORS.positive }, { label: "Overspent", color: COLORS.negative }, { label: "Running total", color: COLORS.line }]} />
    </>
  );
}

export function PredictionChart({ prediction, currency }) {
  const data = predictionData(prediction);
  return (
    <>
      <Frame label={`Bar chart of spending in past months, followed by the estimate for ${formatMonth(prediction.target_month)}. Dots show what this method would have estimated for each past month. The figures are in the table below.`}>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="currentColor" strokeOpacity={0.15} />
          <XAxis dataKey="label" {...AXIS} minTickGap={12} />
          <YAxis tickFormatter={(v) => compact(currency).format(v)} width={60} {...AXIS} />
          <Tooltip cursor={{ fill: "currentColor", fillOpacity: 0.06 }} content={<MoneyTooltip currency={currency} lines={[
            { field: "actual", label: "Actually spent", optional: true }, { field: "predicted", label: "Test estimate", optional: true },
            { field: "estimate", label: "Estimate", optional: true }, { field: "low", label: "Low end", optional: true }, { field: "high", label: "High end", optional: true }]} />} />
          <Bar dataKey="value" maxBarSize={44} radius={[4, 4, 0, 0]}>
            {data.map((d) => <Cell key={d.label} fill={COLORS.expenses} {...(d.isForecast && { fillOpacity: 0.2, stroke: COLORS.expenses, strokeWidth: 1.5, strokeDasharray: "4 3" })} />)}
            <ErrorBar dataKey="spread" width={8} strokeWidth={2} stroke="currentColor" />
          </Bar>
          <Line dataKey="backtest" type="linear" stroke={COLORS.backtest} strokeWidth={2} dot={{ r: 4, fill: COLORS.backtest, strokeWidth: 0 }} />
        </ComposedChart>
      </Frame>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-soft">
        <li className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: COLORS.expenses }} aria-hidden="true" />Actually spent</li>
        <li className="flex items-center gap-2"><span className="size-2.5 rounded-sm border border-dashed" style={{ borderColor: COLORS.expenses, background: `${COLORS.expenses}33` }} aria-hidden="true" />Estimate, with its typical error</li>
        <li className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: COLORS.backtest }} aria-hidden="true" />What this method would have estimated</li>
      </ul>
    </>
  );
}
