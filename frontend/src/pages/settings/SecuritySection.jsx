import { useRef, useState } from "react";
import { changePassword } from "@/api/auth";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { PasswordInput } from "@/components/ui/Input";
import { useToast } from "@/context/ToastContext";

const EMPTY = { current: "", next: "", confirm: "" };

export function SecuritySection() {
  const toast = useToast();
  const formEl = useRef(null);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const focusFirstError = () => requestAnimationFrame(() => formEl.current?.querySelector('[aria-invalid="true"]')?.focus());

  async function onSubmit(e) {
    e.preventDefault();
    const found = {};
    if (!form.current) found.current = "Enter your current password.";
    if (form.next.length < 8) found.next = "Use at least 8 characters.";
    else if (form.next === form.current) found.next = "Choose a password that is different from your current one.";
    if (form.confirm !== form.next) found.confirm = "The two new passwords don't match.";
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) { focusFirstError(); return; }

    setSaving(true);
    try {
      await changePassword({ oldPassword: form.current, newPassword: form.next });
      setForm(EMPTY);
      toast.success("Password changed. Your other devices will be signed out within 10 minutes.");
    } catch (err) {
      if (err.code === "validation_error") {
        const f = err.fieldErrors;
        setErrors({ current: f.old_password, next: f.new_password });
        setFormError(f.form ?? "");
        focusFirstError();
      } else {
        setFormError(err.message);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={formEl} onSubmit={onSubmit} noValidate className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-ink">Password</h2>
        <p className="mt-1 text-sm text-ink-soft">Changing your password signs your other devices out within 10 minutes. This device stays signed in.</p>
      </div>
      {formError && <Alert tone="error">{formError}</Alert>}
      <PasswordInput label="Current password" autoComplete="current-password" value={form.current} onChange={set("current")} error={errors.current} />
      <PasswordInput label="New password" autoComplete="new-password" value={form.next} onChange={set("next")} error={errors.next}
        hint="At least 8 characters. Avoid common passwords and all-number passwords." />
      <PasswordInput label="Confirm new password" autoComplete="new-password" value={form.confirm} onChange={set("confirm")} error={errors.confirm} />
      <Button type="submit" loading={saving}>Change password</Button>
    </form>
  );
}
