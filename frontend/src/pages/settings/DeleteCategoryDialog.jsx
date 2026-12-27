import { useState } from "react";
import { deleteCategory } from "@/api/categories";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Select } from "@/components/ui/Select";
import { plural } from "@/utils/due";

/** Two steps, so nothing is ever lost silently: first an ordinary confirmation; if the category turns out to be in
 *  use, the server says how many things use it and we ask where to move them before deleting. */
export function DeleteCategoryDialog({ category, alternatives, onClose, onDeleted }) {
  const [step, setStep] = useState("confirm");     // "confirm" | "move"
  const [usage, setUsage] = useState(null);        // { transactions, recurring } from the server
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(reassignTo) {
    setBusy(true);
    setError("");
    try {
      await deleteCategory(category.id, { reassignTo });
      onDeleted();
    } catch (err) {
      if (err.code === "category_in_use" && !reassignTo) { setUsage(err.details ?? { transactions: 0, recurring: 0 }); setStep("move"); }
      else setError(err.message);
      setBusy(false);
    }
  }

  const used = usage ? [usage.transactions > 0 && plural(usage.transactions, "transaction"), usage.recurring > 0 && plural(usage.recurring, "recurring payment")].filter(Boolean).join(" and ") : "";

  return (
    <Modal open onClose={onClose} busy={busy} size="sm" title={step === "confirm" ? `Delete ${category.name}?` : `${category.name} is in use`}
      footer={step === "confirm" ? (
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy} data-autofocus>Cancel</Button>
          <Button variant="danger" onClick={() => run()} loading={busy}>Delete</Button>
        </>
      ) : (
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="danger" onClick={() => run(target)} loading={busy} disabled={!target}>Move and delete</Button>
        </>
      )}>
      {error && <Alert tone="error" className="mb-4">{error}</Alert>}
      {step === "confirm" ? (
        <div className="space-y-2 text-sm text-ink-soft">
          <p>This custom category will be removed.</p>
          <p>Any budget you set for it is deleted with it.</p>
        </div>
      ) : (
        <div className="space-y-4 text-sm text-ink-soft">
          <p><span className="font-medium text-ink">{category.name}</span> is used by {used}. Choose a category to move {usage.transactions + usage.recurring === 1 ? "it" : "them"} to, then it can be deleted.</p>
          <Select label="Move to" value={target} onChange={(e) => setTarget(e.target.value)} data-autofocus>
            <option value="">Choose a category</option>
            {alternatives.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <p>Any budget you set for {category.name} is deleted with it.</p>
        </div>
      )}
    </Modal>
  );
}
