import { lazy } from "react";
import { fetchPrediction } from "@/api/analytics";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { useFetch } from "@/hooks/useFetch";
import { formatMoney, formatMonth, formatMonthShort } from "@/utils/format";
import { ChartCard } from "./ChartCard";

const PredictionChart = lazy(() => import("./charts").then((m) => ({ default: m.PredictionChart })));

const FEW_TESTS = 4;      // an average over fewer months than this says little, so the card says so

/** "$141": an average error is not precise to the cent. Errors under one unit keep their decimals. */
const about = (value, currency) => formatMoney(value, currency, { whole: Number(value) >= 1 });

function trackRecord({ metrics }, currency) {
  const { mae, baseline_mae, improvement_percent, backtest_months: months } = metrics;
  const tested = `Tested on ${months === 1 ? "1 past month" : `${months} past months`}`;
  const comparison = improvement_percent > 0 ? `, versus ${about(baseline_mae, currency)} for simply repeating the month before` : "";
  return `${tested}, this method missed by about ${about(mae, currency)} on average${comparison}.`;
}

function NoForecast({ data }) {
  const { reason, message, months_available: have, months_required: need } = data;
  return (
    <div className="mx-auto max-w-md py-8 text-center">
      <p className="text-sm text-ink-soft">{message}</p>
      {reason === "not_enough_history" && (
        <div className="mt-4">
          <ProgressBar value={(have / need) * 100} label="Months of history collected" />
          <p className="mt-2 text-[13px] text-ink-soft">{have} of {need} months</p>
        </div>
      )}
    </div>
  );
}

function Method({ data }) {
  return (
    <details className="mt-4 text-[13px] text-ink-soft">
      <summary className="cursor-pointer font-medium text-brand-text">How this works</summary>
      <div className="mt-2 max-w-prose space-y-2">
        <p>Method used: <span className="font-medium text-ink">{data.model.label}</span>. {data.model.description}</p>
        <p>We try {data.candidates.length} simple methods on your own past months. Each month is estimated using only the months before it, then compared with what you really spent. The method with the smallest average miss is used.</p>
        <p>
          Learned from {formatMonth(data.trained_from)} to {formatMonth(data.trained_to)}, without the current unfinished month.
          {data.gap_months > 0 && ` ${data.gap_months === 1 ? "1 month has" : `${data.gap_months} months have`} no recorded expenses and ${data.gap_months === 1 ? "counts" : "count"} as zero.`}
        </p>
        <p>It cannot know about one-off costs or changes in your plans. Only your own transactions are used.</p>
      </div>
    </details>
  );
}

function Forecast({ data, currency }) {
  const exact = Number(data.typical_error) === 0;
  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <div>
        <p className="text-[13px] font-medium text-ink-soft">Expected spending in {formatMonth(data.target_month)}</p>
        <p className="figure mt-2 text-[28px] font-semibold leading-none text-ink">{formatMoney(data.predicted_expenses, currency)}</p>
        {!exact && <p className="mt-3 text-sm text-ink">Give or take about {about(data.typical_error, currency)}</p>}
        <p className="mt-3 text-[13px] text-ink-soft">{exact ? "It matched your past months exactly, because they followed a steady pattern." : trackRecord(data, currency)}</p>
        {data.metrics.backtest_months < FEW_TESTS && <p className="mt-2 text-[13px] text-ink-soft">That is a short track record, so treat this as a rough estimate.</p>}
        <Method data={data} />
      </div>
      <div className="min-w-0"><PredictionChart prediction={data} currency={currency} /></div>
    </div>
  );
}

/** The estimate always covers the user's current month, so it does not follow the period picker above. */
export function PredictionCard({ currency, className }) {
  const query = useFetch(fetchPrediction);
  return (
    <ChartCard className={className} title="Spending estimate" query={query}
      description="For the current month, based on your completed months. The period above does not change it."
      isEmpty={(d) => d.status !== "ok"} renderEmpty={(d) => <NoForecast data={d} />}
      table={{
        columns: ["Month", "Spent", "Estimate"],
        rows: (d) => [...d.history.map((h) => [formatMonthShort(h.month), formatMoney(h.actual, currency), formatMoney(h.predicted, currency)]),
          [formatMonthShort(d.target_month), "–", formatMoney(d.predicted_expenses, currency)]],
      }}>
      {(d) => <Forecast data={d} currency={currency} />}
    </ChartCard>
  );
}
