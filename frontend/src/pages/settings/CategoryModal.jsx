import { useRef, useState } from "react";
import { createCategory, updateCategory } from "@/api/categories";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { ColorPicker } from "@/components/ui/ColorPicker";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Segmented } from "@/components/ui/Segmented";

const FORM_ID = "category-form";

/** Add a custom category, or change the name and colour of one. A category's type is fixed once created
 *  (its transactions already depend on it), so editing shows it but does not let you change it. */
export function CategoryModal({ category, defaultType = "expense", onClose, onSaved }) {
  const editing = Boolean(category);
  const formEl = useRef(null);
  const [form, setForm] = useState({ name: category?.name ?? "", type: category?.type ?? defaultType, color: category?.color ?? "#6366F1" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const focusFirstError = () => requestAnimationFrame(() => formEl.current?.querySelector('[aria-invalid="true"]')?.focus());

  async function onSubmit(e) {
    e.preventDefault();
    const found = {};
    if (!form.name.trim()) found.name = "Give the category a name.";
    setErrors(found);
    setFormError("");
    if (Object.keys(found).length) { focusFirstError(); return; }

    setSaving(true);
    try {
      const body = { name: form.name.trim(), color: form.color };
      const saved = editing ? await updateCategory(category.id, body) : await createCategory({ ...body, type: form.type });
      onSaved(saved, editing);
    } catch (err) {
      if (err.code === "validation_error") { setErrors(err.fieldErrors); setFormError(err.fieldErrors.form ?? ""); focusFirstError(); }
      else setFormError(err.message);
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} busy={saving} size="sm" title={editing ? "Edit category" : "Add category"}
      footer={<>
        <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button type="submit" form={FORM_ID} loading={saving}>{editing ? "Save changes" : "Add category"}</Button>
      </>}>
      <form id={FORM_ID} ref={formEl} onSubmit={onSubmit} noValidate className="space-y-5">
        {formError && <Alert tone="error">{formError}</Alert>}
        {editing ? (
          <p className="rounded-lg bg-surface-muted px-4 py-2.5 text-sm text-ink-soft">Type: <span className="font-medium text-ink">{category.type === "income" ? "Income" : "Expense"}</span>. It can't be changed.</p>
        ) : (
          <Segmented legend="Type" name="category-type" value={form.type} onChange={(type) => setForm((f) => ({ ...f, type }))} options={[{ value: "expense", label: "Expense" }, { value: "income", label: "Income" }]} />
        )}
        <Input label="Name" maxLength={50} placeholder={form.type === "income" ? "e.g. Side projects" : "e.g. Pets"} value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} error={errors.name} data-autofocus />
        <ColorPicker legend="Colour" value={form.color} onChange={(color) => setForm((f) => ({ ...f, color }))} error={errors.color} />
      </form>
    </Modal>
  );
}
