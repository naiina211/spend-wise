import { useRef, useState } from "react";
import { addContribution } from "@/api/goals";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useAuth } from "@/context/AuthContext";
import { todayIn } from "@/utils/dates";
import { formatMoney } from "@/utils/format";
import { validateAmount } from "@/utils/money";

const FORM_ID = "contribution-form";

export function ContributionModal({ goal, onClose, onSaved }) {
  const { user } = useAuth();
  const today = todayIn(user.profile.timezone);
  const formEl = useRef(null);
  const [form, setForm] = useState({ amount: "", date: today, note: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const focusFirstError = () => requestAnimationFrame(() => formEl.current?.querySelector('[aria-invalid="true"]')?.focus());

  async function onSubmit(e) {
    e.preventDefault();
    const found = {};
    const amountError = validateAmount(form.amount);
    if (amountError) found.amount = amountError;
    if (!form.date) found.date = "Choose a date.";
    else if (form.date > today) found.date = "A contribution can't be dated in the future.";
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) { focusFirstError(); return; }

    setSaving(true);
    try {
      const { goal: updated } = await addContribution(goal.id, { amount: form.amount.trim(), date: form.date, ...(form.note.trim() ? { note: form.note.trim() } : {}) });
      onSaved(updated);
    } catch (err) {
      if (err.code === "validation_error") { setErrors(err.fieldErrors); setFormError(err.fieldErrors.form ?? ""); focusFirstError(); }
      else setFormError(err.message);
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={saving} size="sm" title="Add contribution" description={`${goal.name}: ${formatMoney(goal.remaining_amount, user.profile.currency)} to go`}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form={FORM_ID} loading={saving}>Add contribution</Button>
      </>}>
      <form id={FORM_ID} ref={formEl} onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}
        <Input label={`Amount (${user.profile.currency})`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={form.amount} onChange={set("amount")} error={errors.amount} data-autofocus />
        <Input label="Date" type="date" max={today} value={form.date} onChange={set("date")} error={errors.date} />
        <Input label="Note" maxLength={255} placeholder="Optional, e.g. March savings" value={form.note} onChange={set("note")} error={errors.note} />
      </form>
    </Modal>
  );
}
