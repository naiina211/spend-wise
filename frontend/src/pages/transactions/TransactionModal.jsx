import { useRef, useState } from "react";
import { createTransaction, updateTransaction } from "@/api/transactions";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Segmented } from "@/components/ui/Segmented";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { useAuth } from "@/context/AuthContext";
import { useCategories } from "@/context/CategoriesContext";
import { PAYMENT_METHODS } from "@/utils/constants";
import { todayIn } from "@/utils/dates";
import { validateAmount } from "@/utils/money";

const FORM_ID = "transaction-form";

/** Mounted only while open (the page renders it conditionally), so every opening starts from fresh state. */
export function TransactionModal({ transaction, onClose, onSaved }) {
  const { user } = useAuth();
  const { expense, income, byId, loading: categoriesLoading } = useCategories();
  const editing = Boolean(transaction);
  const formEl = useRef(null);

  const [form, setForm] = useState(() => ({
    type: transaction?.type ?? "expense",
    amount: transaction?.amount ?? "",
    category: transaction ? String(transaction.category) : "",
    description: transaction?.description ?? "",
    date: transaction?.date ?? todayIn(user.profile.timezone),
    payment_method: transaction?.payment_method ?? "other",
    notes: transaction?.notes ?? "",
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
    if (!form.date) found.date = "Choose a date.";
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) { focusFirstError(); return; }

    setSaving(true);
    const payload = { type: form.type, category: Number(form.category), amount: form.amount.trim(), description: form.description.trim(),
      date: form.date, payment_method: form.payment_method, notes: form.notes.trim() };
    try {
      const saved = editing ? await updateTransaction(transaction.id, payload) : await createTransaction(payload);
      onSaved(saved, editing);
    } catch (err) {
      if (err.code === "validation_error") {
        const fields = err.fieldErrors;
        setErrors(fields);
        if (fields.form) setFormError(fields.form);
        focusFirstError();
      } else {
        setFormError(err.message);
      }
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={saving} title={editing ? "Edit transaction" : "Add transaction"}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form={FORM_ID} loading={saving}>{editing ? "Save changes" : "Add transaction"}</Button>
      </>}>
      <form id={FORM_ID} ref={formEl} onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}
        <Segmented legend="Type" name="tx-type" value={form.type} onChange={setType} options={[{ value: "expense", label: "Expense" }, { value: "income", label: "Income" }]} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={`Amount (${user.profile.currency})`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={form.amount}
            onChange={set("amount")} error={errors.amount} data-autofocus />
          <Input label="Date" type="date" value={form.date} onChange={set("date")} error={errors.date} />
        </div>
        <Select label="Category" value={form.category} onChange={set("category")} error={errors.category} disabled={categoriesLoading}>
          <option value="">{categoriesLoading ? "Loading categories…" : "Choose a category"}</option>
          {choices.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </Select>
        <Input label="Description" maxLength={255} placeholder={form.type === "income" ? "e.g. March salary" : "e.g. Groceries"} value={form.description}
          onChange={set("description")} error={errors.description} />
        <Select label="Payment method" value={form.payment_method} onChange={set("payment_method")} error={errors.payment_method}>
          {PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </Select>
        <Textarea label="Notes" hint="Optional" maxLength={1000} value={form.notes} onChange={set("notes")} error={errors.notes} />
      </form>
    </Modal>
  );
}
