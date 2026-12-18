import { useState } from "react";
import { Link } from "react-router-dom";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Input, PasswordInput } from "@/components/ui/Input";
import { useAuth } from "@/context/AuthContext";
import { AuthLayout } from "./AuthLayout";

export default function Login() {
  const { signIn, expired } = useAuth();
  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const set = (field) => (e) => setForm((f) => ({ ...f, [field]: e.target.value }));

  async function onSubmit(e) {
    e.preventDefault();
    const found = {};
    if (!form.email.includes("@")) found.email = "Enter the email address you signed up with.";
    if (!form.password) found.password = "Enter your password.";
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) return;

    setSubmitting(true);
    try {
      await signIn({ email: form.email.trim(), password: form.password });  // the route guard then moves you on
    } catch (err) {
      if (err.code === "validation_error") setErrors(err.fieldErrors);
      else setFormError(err.code === "invalid_credentials" ? "That email and password don't match. Check them and try again." : err.message);
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout title="Sign in" subtitle="Welcome back. Enter your details to continue."
      footer={<>New to SpendWise? <Link to="/register" className="font-medium text-brand-text hover:underline">Create an account</Link></>}>
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        {expired && !formError && <Alert tone="info">Your session expired. Sign in again to continue.</Alert>}
        {formError && <Alert tone="error">{formError}</Alert>}
        <Input label="Email" type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set("email")} error={errors.email} autoFocus />
        <PasswordInput label="Password" autoComplete="current-password" value={form.password} onChange={set("password")} error={errors.password} />
        <Button type="submit" size="lg" loading={submitting} className="w-full">Sign in</Button>
      </form>
    </AuthLayout>
  );
}
