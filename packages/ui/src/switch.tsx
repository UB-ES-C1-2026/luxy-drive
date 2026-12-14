import { type InputHTMLAttributes, type ReactNode, useId } from "react";
import { cx, focusRing } from "./utils";

export type SwitchProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role"> & {
  label: string;
  /** Texto de ayuda bajo la etiqueta. */
  hint?: ReactNode;
};

/** Interruptor de encendido/apagado (por ejemplo, activar los avisos). Es un checkbox nativo. */
export function Switch({ label, hint, id, checked, className, ...props }: SwitchProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  return (
    <div className={cx("flex items-start justify-between gap-4", className)}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={inputId} className="text-title-md text-ink">
          {label}
        </label>
        {hint && (
          <p id={hintId} className="text-body-sm text-muted">
            {hint}
          </p>
        )}
      </div>
      <span className="relative inline-flex shrink-0">
        <input
          id={inputId}
          type="checkbox"
          role="switch"
          checked={checked}
          aria-checked={checked}
          aria-describedby={hint ? hintId : undefined}
          className={cx(
            "peer h-7 w-12 cursor-pointer appearance-none rounded-full bg-hairline transition-colors checked:bg-ink disabled:cursor-not-allowed disabled:opacity-60",
            focusRing,
          )}
          {...props}
        />
        <span
          aria-hidden
          className="pointer-events-none absolute top-0.5 left-0.5 size-6 rounded-full bg-canvas shadow-float transition-transform peer-checked:translate-x-5"
        />
      </span>
    </div>
  );
}
