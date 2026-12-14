import type { ReactNode } from "react";
import { useId } from "react";
import { cx } from "./utils";

export type RadioCardOption = {
  value: string;
  label: string;
  description?: string;
  icon?: ReactNode;
};

export type RadioCardsProps = {
  /** Pregunta del grupo; visible encima de las opciones. */
  label: string;
  options: RadioCardOption[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
};

/**
 * Elegir una opción dentro de un formulario (por ejemplo, el método de pago). Son radios
 * nativos: se navegan con las flechas y no envían nada al elegir, a diferencia de ChoiceCards.
 */
export function RadioCards({
  label,
  options,
  value,
  onChange,
  disabled = false,
  className,
}: RadioCardsProps) {
  const name = useId();
  return (
    <fieldset className={cx("m-0 flex min-w-0 flex-col gap-3 border-0 p-0", className)}>
      <legend className="mb-3 text-caption text-muted">{label}</legend>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <label
            key={option.value}
            className={cx(
              "flex cursor-pointer items-start gap-3 rounded-md border bg-canvas p-4 text-ink transition-colors [&_svg]:size-6 [&_svg]:stroke-[1.5]",
              "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
              selected
                ? "border-ink shadow-[inset_0_0_0_1px_var(--color-ink)]"
                : "border-hairline hover:border-ink",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              disabled={disabled}
              onChange={() => onChange(option.value)}
              className="mt-1 size-4 shrink-0 accent-ink"
            />
            {option.icon}
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-title-md">{option.label}</span>
              {option.description && (
                <span className="text-body-sm text-muted">{option.description}</span>
              )}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
