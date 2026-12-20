import { useRef, useState } from "react";
import { createBudget, updateBudget } from "@/api/budgets";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { useAuth } from "@/context/AuthContext";
import { formatMonth } from "@/utils/format";
import { validateAmount } from "@/utils/money";

const FORM_ID = "budget-form";

/** Add a budget (overall or for one category) or change the amount of an existing one. Only the amount
 *  of an existing budget can change: a different category or month is a different budget. */
export function BudgetModal({ budget, month, categories, overallAvailable, preset, onClose, onSaved }) {
  const { user } = useAuth();
  const editing = Boolean(budget);
  const formEl = useRef(null);
  const [target, setTarget] = useState(preset ?? (overallAvailable ? "overall" : categories[0] ? String(categories[0].id) : ""));
  const [amount, setAmount] = useState(budget?.amount ?? "");
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const focusFirstError = () => requestAnimationFrame(() => formEl.current?.querySelector('[aria-invalid="true"]')?.focus());

  async function onSubmit(e) {
    e.preventDefault();
    const found = {};
    const amountError = validateAmount(amount);
    if (amountError) found.amount = amountError;
    if (!editing && !target) found.category = "Choose what this budget is for.";
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) { focusFirstError(); return; }

    setSaving(true);
    try {
      if (editing) await updateBudget(budget.id, amount.trim());
      else await createBudget({ category: target === "overall" ? null : Number(target), month, amount: amount.trim() });
      onSaved(editing);
    } catch (err) {
      if (err.code === "validation_error") {
        const fields = err.fieldErrors;
        setErrors(fields);
        setFormError(fields.form || fields.month || "");
        focusFirstError();
      } else {
        setFormError(err.message);
      }
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={saving} size="sm" title={editing ? `Edit ${budget.label}` : "Add budget"} description={`For ${formatMonth(month)}`}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form={FORM_ID} loading={saving}>{editing ? "Save changes" : "Add budget"}</Button>
      </>}>
      <form id={FORM_ID} ref={formEl} onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}
        {!editing && (
          <Select label="Budget for" value={target} onChange={(e) => setTarget(e.target.value)} error={errors.category}>
            {!target && <option value="">Choose…</option>}
            {overallAvailable && <option value="overall">Overall monthly budget</option>}
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        )}
        <Input label={`Amount (${user.profile.currency})`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount}
          onChange={(e) => setAmount(e.target.value)} error={errors.amount} data-autofocus
          hint={editing ? undefined : "The most you plan to spend this month."} />
      </form>
    </Modal>
  );
}
