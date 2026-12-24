import { useRef, useState } from "react";
import { createRecurring, updateRecurring } from "@/api/recurring";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useAuth } from "@/context/AuthContext";
import { useCategories } from "@/context/CategoriesContext";
import { FREQUENCIES, PAYMENT_METHODS, frequencyLabel } from "@/utils/constants";
import { todayIn } from "@/utils/dates";
import { formatDate } from "@/utils/format";
import { validateAmount } from "@/utils/money";

const FORM_ID = "recurring-form";

/** Add a recurring payment, or change one. Its type, how often it repeats and when it started are fixed once
 *  created (changing them would rewrite its history); to change those, delete it and add a new one. */
export function RecurringModal({ rule, onClose, onSaved }) {
  const { user } = useAuth();
  const { expense, income, byId, loading: categoriesLoading } = useCategories();
  const editing = Boolean(rule);
  const today = todayIn(user.profile.timezone);
  const formEl = useRef(null);

  const [form, setForm] = useState(() => ({
    type: rule?.type ?? "expense", amount: rule?.amount ?? "", category: rule ? String(rule.category) : "", description: rule?.description ?? "",
    payment_method: rule?.payment_method ?? "other", notes: rule?.notes ?? "", frequency: rule?.frequency ?? "monthly",
    start_date: rule?.start_date ?? today, end_date: rule?.end_date ?? "",
  }));
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const setType = (type) => setForm((f) => ({ ...f, type, category: byId[f.category]?.type === type ? f.category : "" }));
  const choices = form.type === "income" ? income : expense;
  const focusFirstError = () => requestAnimationFrame(() => formEl.current?.querySelector('[aria-invalid="true"]')?.focus());

  async function onSubmit(e) {
    e.preventDefault();
    const found = {};
    const amountError = validateAmount(form.amount);
    if (amountError) found.amount = amountError;
    if (!form.category) found.category = "Choose a category.";
    if (!form.description.trim()) found.description = "Add a short description.";
    if (!form.start_date) found.start_date = "Choose a start date.";
    if (form.end_date && form.start_date && form.end_date < form.start_date) found.end_date = "The end date can't be before the start date.";
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) { focusFirstError(); return; }

    setSaving(true);
    const shared = { category: Number(form.category), amount: form.amount.trim(), description: form.description.trim(), payment_method: form.payment_method,
      notes: form.notes.trim(), end_date: form.end_date || null };
    try {
      const saved = editing ? await updateRecurring(rule.id, shared)
        : await createRecurring({ ...shared, type: form.type, frequency: form.frequency, start_date: form.start_date });
      onSaved(saved, editing);
    } catch (err) {
      if (err.code === "validation_error") { setErrors(err.fieldErrors); setFormError(err.fieldErrors.form ?? ""); focusFirstError(); }
      else setFormError(err.message);
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={saving} title={editing ? "Edit recurring payment" : "Add recurring payment"}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form={FORM_ID} loading={saving}>{editing ? "Save changes" : "Add recurring payment"}</Button>
      </>}>
      <form id={FORM_ID} ref={formEl} onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}
        {editing ? (
          <dl className="grid grid-cols-3 gap-3 rounded-lg bg-surface-muted px-4 py-3 text-sm">
            <div><dt className="text-[13px] text-ink-faint">Type</dt><dd className="font-medium text-ink">{rule.type === "income" ? "Income" : "Expense"}</dd></div>
            <div><dt className="text-[13px] text-ink-faint">Repeats</dt><dd className="font-medium text-ink">{frequencyLabel(rule.frequency)}</dd></div>
            <div><dt className="text-[13px] text-ink-faint">Started</dt><dd className="font-medium text-ink">{formatDate(rule.start_date)}</dd></div>
            <p className="col-span-3 text-[13px] text-ink-soft">These can't be changed. To change them, delete this and add a new one.</p>
          </dl>
        ) : (
          <Segmented legend="Type" name="rec-type" value={form.type} onChange={setType} options={[{ value: "expense", label: "Expense" }, { value: "income", label: "Income" }]} />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={`Amount (${user.profile.currency})`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={form.amount} onChange={set("amount")} error={errors.amount} data-autofocus />
          {!editing && (
            <Select label="Repeats" value={form.frequency} onChange={set("frequency")} error={errors.frequency}>
              {FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
            </Select>
          )}
        </div>
        <Select label="Category" value={form.category} onChange={set("category")} error={errors.category} disabled={categoriesLoading}>
          <option value="">{categoriesLoading ? "Loading categories…" : "Choose a category"}</option>
          {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Input label="Description" maxLength={255} placeholder={form.type === "income" ? "e.g. Monthly salary" : "e.g. Rent"} value={form.description} onChange={set("description")} error={errors.description} />
        <div className="grid gap-4 sm:grid-cols-2">
          {!editing && <Input label="Starts on" type="date" value={form.start_date} onChange={set("start_date")} error={errors.start_date}
            hint="Today or earlier adds the payments already due, right away." />}
          <Input label="Ends on" type="date" min={form.start_date || undefined} value={form.end_date} onChange={set("end_date")} error={errors.end_date} hint="Optional. Leave empty to repeat until you stop it." />
        </div>
        <Select label="Payment method" value={form.payment_method} onChange={set("payment_method")} error={errors.payment_method}>
          {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </Select>
        <Textarea label="Notes" hint="Optional" maxLength={1000} value={form.notes} onChange={set("notes")} error={errors.notes} />
      </form>
    </Modal>
  );
}
