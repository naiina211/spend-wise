import { Button } from "./Button";
import { Modal } from "./Modal";

export function ConfirmDialog({ open, title, children, confirmLabel = "Delete", loading = false, onConfirm, onCancel }) {
  return (
    <Modal open={open} onClose={onCancel} title={title} size="sm" busy={loading}
      footer={<>
        <Button variant="secondary" onClick={onCancel} disabled={loading} data-autofocus>Cancel</Button>
        <Button variant="danger" onClick={onConfirm} loading={loading}>{confirmLabel}</Button>
      </>}>
      <div className="text-sm text-ink-soft">{children}</div>
    </Modal>
  );
}
