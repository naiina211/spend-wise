import { Spinner } from "./Spinner";

const base = "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60";
const variants = {
  primary: "bg-brand-600 text-white hover:bg-brand-700",
  secondary: "border border-line-strong bg-surface text-ink hover:bg-surface-muted",
  ghost: "text-ink-soft hover:bg-surface-muted hover:text-ink",
  danger: "bg-rose-600 text-white hover:bg-rose-700",
};
const sizes = { sm: "h-8 px-3 text-[13px]", md: "h-10 px-4 text-sm", lg: "h-11 px-5 text-sm" };

/** Class names for anything that should look like a button (for example a router <Link>). */
export const buttonClass = ({ variant = "primary", size = "md", className = "" } = {}) =>
  `${base} ${variants[variant]} ${sizes[size]} ${className}`;

export function Button({ variant = "primary", size = "md", loading = false, disabled, className = "", children, type = "button", ...props }) {
  return (
    <button type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={buttonClass({ variant, size, className })} {...props}>
      {loading && <Spinner />}
      {children}
    </button>
  );
}
