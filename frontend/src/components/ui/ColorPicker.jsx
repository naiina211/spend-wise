import { Check } from "lucide-react";
import { CATEGORY_COLORS } from "@/utils/constants";

/** A row of colour swatches built on radio inputs (keyboard and screen-reader friendly: each has a name). */
export function ColorPicker({ legend, name = "color", value, onChange, error }) {
  const known = CATEGORY_COLORS.some((c) => c.value.toLowerCase() === value.toLowerCase());
  const options = known ? CATEGORY_COLORS : [{ name: "Current colour", value }, ...CATEGORY_COLORS];   // keep a colour set elsewhere selectable
  return (
    <fieldset aria-describedby={error ? `${name}-error` : undefined}>
      <legend className="mb-2 text-sm font-medium text-ink">{legend}</legend>
      <div className="flex flex-wrap gap-2.5">
        {options.map((c) => {
          const selected = c.value.toLowerCase() === value.toLowerCase();
          return (
            <label key={c.value} className="relative">
              <input type="radio" name={name} value={c.value} checked={selected} onChange={() => onChange(c.value)} className="peer sr-only" />
              <span style={{ background: c.value }}
                className="grid size-8 cursor-pointer place-items-center rounded-full ring-offset-2 ring-offset-surface transition-shadow hover:ring-2 hover:ring-line-strong peer-checked:ring-2 peer-checked:ring-ink peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-500">
                {selected && <Check className="size-4 text-white drop-shadow" aria-hidden="true" />}
                <span className="sr-only">{c.name}</span>
              </span>
            </label>
          );
        })}
      </div>
      {error && <p id={`${name}-error`} className="mt-1.5 text-[13px] text-danger">{error}</p>}
    </fieldset>
  );
}
