import { useState } from "react";
import { MapPin } from "lucide-react";
import { updateMe } from "@/api/auth";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { CURRENCIES } from "@/utils/constants";
import { deviceTimezone, timezoneGroups } from "@/utils/timezones";

export function ProfileSection() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const initial = { first_name: user.first_name, last_name: user.last_name, currency: user.profile.currency, timezone: user.profile.timezone };
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));
  const dirty = Object.keys(initial).some((k) => form[k].trim() !== initial[k]);
  const device = deviceTimezone();

  async function onSubmit(e) {
    e.preventDefault();
    setErrors({});
    setFormError("");
    setSaving(true);
    try {
      const saved = await updateMe({ first_name: form.first_name.trim(), last_name: form.last_name.trim(), profile: { currency: form.currency, timezone: form.timezone } });
      setUser(saved);
      setForm({ first_name: saved.first_name, last_name: saved.last_name, currency: saved.profile.currency, timezone: saved.profile.timezone });
      toast.success("Profile saved");
    } catch (err) {
      if (err.code === "validation_error") { setErrors(err.fieldErrors); setFormError(err.fieldErrors.form ?? ""); } else setFormError(err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-ink">Profile</h2>
        <p className="mt-1 text-sm text-ink-soft">Your name, and the currency and timezone SpendWise uses to show your money and decide what "today" and "this month" mean.</p>
      </div>
      {formError && <Alert tone="error">{formError}</Alert>}

      <div className="rounded-lg bg-surface-muted px-4 py-3 text-sm">
        <p className="text-[13px] text-ink-faint">Email</p>
        <p className="font-medium text-ink">{user.email}</p>
        <p className="mt-1 text-[13px] text-ink-soft">This is how you sign in. It can't be changed here.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="First name" autoComplete="given-name" value={form.first_name} onChange={set("first_name")} error={errors.first_name} />
        <Input label="Last name" autoComplete="family-name" value={form.last_name} onChange={set("last_name")} error={errors.last_name} />
      </div>

      <Select label="Currency" value={form.currency} onChange={set("currency")} error={errors["profile.currency"]}>
        {CURRENCIES.map((c) => <option key={c.value} value={c.value}>{c.value} · {c.label}</option>)}
      </Select>
      <p className="-mt-3 text-[13px] text-ink-faint">This changes how amounts are labelled. It does not convert amounts you've already recorded.</p>

      <div>
        <Select label="Timezone" value={form.timezone} onChange={set("timezone")} error={errors["profile.timezone"]}>
          {timezoneGroups(user.profile.timezone).map((g) => (
            <optgroup key={g.region} label={g.region}>{g.items.map((z) => <option key={z.value} value={z.value}>{z.label}</option>)}</optgroup>
          ))}
        </Select>
        {device && device !== form.timezone && (
          <button type="button" onClick={() => setForm((f) => ({ ...f, timezone: device }))} className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-text hover:underline">
            <MapPin className="size-3.5" aria-hidden="true" />Use this device's timezone ({device})
          </button>
        )}
      </div>

      <div className="flex items-center gap-3">
        <Button type="submit" loading={saving} disabled={!dirty}>Save changes</Button>
        {!dirty && <span className="text-[13px] text-ink-faint">No changes to save</span>}
      </div>
    </form>
  );
}
