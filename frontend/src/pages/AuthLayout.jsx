import { Check } from "lucide-react";
import { Logo } from "@/components/ui/Logo";

const POINTS = [
  "Budgets that warn you at 80% and again at 100%",
  "Your spending patterns, explained in plain language",
  "Savings goals with a monthly target to aim for",
];

export function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[5fr_6fr]">
      <section aria-label="About SpendWise" className="hidden flex-col justify-between bg-brand-700 p-12 text-white lg:flex">
        <Logo inverted />
        <div className="max-w-md">
          <p className="text-[34px] font-semibold leading-[1.15] tracking-tight">Know where your money goes.</p>
          <p className="mt-4 text-base leading-relaxed text-indigo-100">Track spending, plan budgets and reach your savings goals from one calm place.</p>
          <ul className="mt-8 space-y-3">
            {POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3 text-[15px] text-indigo-50">
                <Check className="mt-0.5 size-4 shrink-0 text-indigo-200" aria-hidden="true" />{point}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-[13px] text-indigo-200">Your data stays private to your account.</p>
      </section>

      <main className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <Logo className="mb-10 lg:hidden" />
          <h1 className="text-2xl font-semibold tracking-tight text-ink">{title}</h1>
          <p className="mt-1.5 text-sm text-ink-soft">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <p className="mt-8 text-center text-sm text-ink-soft">{footer}</p>
        </div>
      </main>
    </div>
  );
}
