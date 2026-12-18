import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input, PasswordInput } from "@/components/ui/Input";
import { useAuth } from "@/context/AuthContext";
import { AuthLayout } from "./AuthLayout";

export default function Register() {
  const { signUp } = useAuth();
  const [form, setForm] = useState({ first_name: "", last_name: "", email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    const found = {};
    if (!form.email.includes("@")) found.email = "Enter a valid email address.";
    if (form.password.length < 8) found.password = "Use at least 8 characters.";
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) return;

    setSubmitting(true);
    try {
      await signUp({ ...form, email: form.email.trim(), first_name: form.first_name.trim(), last_name: form.last_name.trim() });
    } catch (err) {
      if (err.code === "validation_error") setErrors(err.fieldErrors);
      else setFormError(err.message);
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout title="Create your account" subtitle="Start tracking your spending in a couple of minutes."
      footer={<>Already have an account? <Link to="/login" className="font-medium text-brand-text hover:underline">Sign in</Link></>}>
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {formError && <Alert tone="error">{formError}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <Input label="First name" autoComplete="given-name" value={form.first_name} onChange={set("first_name")} error={errors.first_name} autoFocus />
          <Input label="Last name" autoComplete="family-name" value={form.last_name} onChange={set("last_name")} error={errors.last_name} />
        </div>
        <Input label="Email" type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set("email")} error={errors.email} />
        <PasswordInput label="Password" autoComplete="new-password" value={form.password} onChange={set("password")} error={errors.password}
          hint="At least 8 characters. Avoid common passwords and all-number passwords." />
        <Button type="submit" size="lg" loading={submitting} className="w-full">Create account</Button>
      </form>
    </AuthLayout>
  );
}
