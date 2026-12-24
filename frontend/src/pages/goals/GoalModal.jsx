import { useRef, useState } from "react";
import { createGoal, updateGoal } from "@/api/goals";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useAuth } from "@/context/AuthContext";
import { todayIn } from "@/utils/dates";
import { validateAmount } from "@/utils/money";

const FORM_ID = "goal-form";

export function GoalModal({ goal, onClose, onSaved }) {
  const { user } = useAuth();
  const editing = Boolean(goal);
  const formEl = useRef(null);
  const [form, setForm] = useState({ name: goal?.name ?? "", target_amount: goal?.target_amount ?? "", target_date: goal?.target_date ?? "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const today = todayIn(user.profile.timezone);
  const focusFirstError = () => requestAnimationFrame(() => formEl.current?.querySelector('[aria-invalid="true"]')?.focus());

  async function onSubmit(e) {
    e.preventDefault();
    const found = {};
    if (!form.name.trim()) found.name = "Give your goal a name.";
    const amountError = validateAmount(form.target_amount);
    if (amountError) found.target_amount = amountError;
    // A date you already had may stay even if it has passed; a new or changed date must not be in the past.
    if (form.target_date && form.target_date < today && form.target_date !== goal?.target_date) found.target_date = "Choose today or a later date.";
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) { focusFirstError(); return; }

    setSaving(true);
    const body = { name: form.name.trim(), target_amount: form.target_amount.trim(), target_date: form.target_date || null };
    try {
      const saved = editing ? await updateGoal(goal.id, body) : await createGoal(body);
      onSaved(saved, editing);
    } catch (err) {
      if (err.code === "validation_error") {
        setErrors(err.fieldErrors);
        setFormError(err.fieldErrors.form ?? "");
        focusFirstError();
      } else {
        setFormError(err.message);
      }
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={saving} size="sm" title={editing ? "Edit goal" : "New savings goal"}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form={FORM_ID} loading={saving}>{editing ? "Save changes" : "Create goal"}</Button>
      </>}>
      <form id={FORM_ID} ref={formEl} onSubmit={onSubmit} noValidate className="space-y-4">
        {formError && <Alert tone="error">{formError}</Alert>}
        <Input label="Goal name" maxLength={100} placeholder="e.g. Emergency fund" value={form.name} onChange={set("name")} error={errors.name} data-autofocus />
        <Input label={`Target amount (${user.profile.currency})`} inputMode="decimal" autoComplete="off" placeholder="0.00" value={form.target_amount}
          onChange={set("target_amount")} error={errors.target_amount} />
        <Input label="Target date" type="date" min={goal?.target_date && goal.target_date < today ? undefined : today} value={form.target_date} onChange={set("target_date")} error={errors.target_date}
          hint="Optional. With a date, we'll show how much to save each month." />
      </form>
    </Modal>
  );
}
