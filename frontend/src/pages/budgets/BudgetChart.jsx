import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/utils/format";
import { PLANNED_COLOR, SPENT_COLOR, toChartData } from "./chartData";

function ChartTooltip({ active, payload, currency }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[13px] shadow-pop">
      <p className="font-medium text-ink">{row.name}</p>
      <p className="text-ink-soft">Planned: <span className="figure text-ink">{formatMoney(row.plannedLabel, currency)}</span></p>
      <p className="text-ink-soft">Spent: <span className="figure text-ink">{formatMoney(row.spentLabel, currency)}</span></p>
    </div>
  );
}

export default function BudgetChart({ categories, currency }) {
  const data = toChartData(categories);
  const compact = new Intl.NumberFormat(undefined, { notation: "compact", style: "currency", currency, maximumFractionDigits: 1 });
  return (
    <div role="img" aria-label="Bar chart comparing the planned amount and the amount spent for each category budget. The same figures are listed above."
      className="text-ink-faint" style={{ height: data.length * 56 + 56 }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 4 }} barGap={3} barCategoryGap="28%">
          <CartesianGrid horizontal={false} stroke="currentColor" strokeOpacity={0.15} />
          <XAxis type="number" tickFormatter={(v) => compact.format(v)} tick={{ fill: "currentColor", fontSize: 12 }} stroke="currentColor" strokeOpacity={0.3} />
          <YAxis type="category" dataKey="name" width={104} tick={{ fill: "currentColor", fontSize: 12 }} stroke="currentColor" strokeOpacity={0.3} />
          <Tooltip cursor={{ fill: "currentColor", fillOpacity: 0.06 }} content={<ChartTooltip currency={currency} />} />
          <Bar dataKey="planned" name="Planned" fill={PLANNED_COLOR} radius={[0, 4, 4, 0]} />
          <Bar dataKey="spent" name="Spent" radius={[0, 4, 4, 0]}>
            {data.map((row) => <Cell key={row.name} fill={SPENT_COLOR[row.status]} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
