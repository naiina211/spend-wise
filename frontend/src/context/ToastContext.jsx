import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { CircleAlert, CircleCheck, X } from "lucide-react";

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id) => setToasts((all) => all.filter((t) => t.id !== id)), []);
  const push = useCallback((tone, message) => {
    const id = nextId.current++;
    setToasts((all) => [...all.slice(-3), { id, tone, message }]);
    setTimeout(() => dismiss(id), tone === "error" ? 8000 : 5000);
  }, [dismiss]);

  const api = useMemo(() => ({ success: (m) => push("success", m), error: (m) => push("error", m) }), [push]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex flex-col items-center gap-2 p-4 sm:items-end sm:p-6">
        {toasts.map(({ id, tone, message }) => {
          const Icon = tone === "error" ? CircleAlert : CircleCheck;
          return (
            <div key={id} role={tone === "error" ? "alert" : "status"}
              className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink shadow-pop">
              <Icon className={`mt-0.5 size-4 shrink-0 ${tone === "error" ? "text-danger" : "text-positive"}`} aria-hidden="true" />
              <p className="min-w-0 flex-1">{message}</p>
              <button type="button" onClick={() => dismiss(id)} aria-label="Dismiss" className="-mr-1 grid size-6 place-items-center rounded-md text-ink-faint hover:bg-surface-muted hover:text-ink">
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}
