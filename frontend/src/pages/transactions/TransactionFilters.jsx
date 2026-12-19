import { useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { PAYMENT_METHODS } from "@/utils/constants";
import { SORTS } from "./filters";

export function CategoryOptions({ expense, income, placeholder }) {
  return (
    <>
      {placeholder && <option value="">{placeholder}</option>}
      <optgroup label="Expenses">{expense.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
      <optgroup label="Income">{income.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>
    </>
  );
}

export function TransactionFilters({ filters, onChange, onClear, active, categories }) {
  // The box updates instantly; the list only reloads once typing pauses.
  const [q, setQ] = useState(filters.q);
  const settled = useDebouncedValue(q, 300);
  useEffect(() => { if (settled !== filters.q) onChange({ q: settled }); }, [settled]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (filters.q !== settled) setQ(filters.q); }, [filters.q]); // eslint-disable-line react-hooks/exhaustive-deps  (e.g. "Clear filters")

  return (
    <Card className="p-4">
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_auto_190px] md:items-end">
        <Input label="Search" hideLabel type="search" placeholder="Search description, notes or category" value={q}
          onChange={(e) => setQ(e.target.value)} leading={<Search className="size-4" aria-hidden="true" />} />
        <Segmented legend="Type" hideLegend name="filter-type" value={filters.type} onChange={(type) => onChange({ type })}
          options={[{ value: "", label: "All" }, { value: "expense", label: "Expenses" }, { value: "income", label: "Income" }]} />
        <Select label="Sort by" hideLabel value={filters.sort} onChange={(e) => onChange({ sort: e.target.value })}>
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </Select>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto] lg:items-end">
        <Select label="Category" value={filters.category} onChange={(e) => onChange({ category: e.target.value })}>
          <CategoryOptions expense={categories.expense} income={categories.income} placeholder="All categories" />
        </Select>
        <Select label="Payment method" value={filters.method} onChange={(e) => onChange({ method: e.target.value })}>
          <option value="">All methods</option>
          {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </Select>
        <Input label="From" type="date" value={filters.from} max={filters.to || undefined} onChange={(e) => onChange({ from: e.target.value })} />
        <Input label="To" type="date" value={filters.to} min={filters.from || undefined} onChange={(e) => onChange({ to: e.target.value })} />
        {active && <Button variant="ghost" onClick={onClear}><X className="size-4" aria-hidden="true" />Clear filters</Button>}
      </div>
    </Card>
  );
}
