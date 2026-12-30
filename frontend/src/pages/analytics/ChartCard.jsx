import { Suspense } from "react";
import { RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";

/** Every chart is also available as plain numbers, so no information lives only inside a picture. */
export function DataTable({ columns, rows }) {
  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-[13px] font-medium text-brand-text">Show data as a table</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-ink-soft">
              {columns.map((c, i) => <th key={c} scope="col" className={`py-1.5 font-medium ${i > 0 ? "text-right" : ""}`}>{c}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr key={row[0]}>{row.map((cell, i) => <td key={i} className={`figure py-1.5 text-ink ${i > 0 ? "text-right" : ""}`}>{cell}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

/** A card that loads, fails and recovers on its own: one broken endpoint never blanks the page. */
export function ChartCard({ title, description, query, isEmpty, emptyText = "No activity in this period.", renderEmpty, table, className = "", children }) {
  const { data, error, loading, reload } = query;
  let content;
  if (loading && !data) content = <Skeleton className="h-[260px] w-full" />;
  else if (error) content = <Alert tone="error" action={<Button size="sm" variant="secondary" onClick={reload}><RefreshCw className="size-3.5" aria-hidden="true" />Try again</Button>}>{error.message}</Alert>;
  else if (isEmpty(data)) content = renderEmpty ? renderEmpty(data) : <p className="grid h-[160px] place-items-center text-center text-sm text-ink-soft">{emptyText}</p>;
  else {
    content = (
      <>
        <Suspense fallback={<Skeleton className="h-[260px] w-full" />}>{children(data)}</Suspense>
        {table && <DataTable columns={table.columns} rows={table.rows(data)} />}
      </>
    );
  }
  return (
    <Card className={`p-5 ${className}`}>
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        {description && <p className="mt-0.5 text-[13px] text-ink-soft">{description}</p>}
      </div>
      <div aria-busy={loading || undefined} className={loading && data ? "opacity-60 transition-opacity" : "transition-opacity"}>{content}</div>
    </Card>
  );
}
