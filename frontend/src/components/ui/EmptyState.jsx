export function EmptyState({ icon: Icon, title, description, children }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {Icon && <div className="mb-4 grid size-11 place-items-center rounded-full bg-surface-muted text-ink-faint"><Icon className="size-5" aria-hidden="true" /></div>}
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {description && <p className="mt-1.5 max-w-sm text-sm text-ink-soft">{description}</p>}
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}
