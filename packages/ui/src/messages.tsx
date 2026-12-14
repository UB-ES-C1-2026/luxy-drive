import { type FormEvent, type HTMLAttributes, type ReactNode, type Ref, useId } from "react";
import { Button } from "./button";
import { cx } from "./utils";

export type StatusPillTone = "confirmed" | "pending" | "rejected";

export type StatusPillProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: StatusPillTone;
};

const dotClass: Record<StatusPillTone, string> = {
  confirmed: "bg-ink",
  pending: "bg-muted",
  rejected: "bg-error",
};

/** Pastilla de estado con indicador circular en tokens de DESIGN.md. */
export function StatusPill({ tone = "pending", className, children, ...props }: StatusPillProps) {
  return (
    <span
      className={cx(
        "inline-flex shrink-0 items-center gap-2 rounded-full border border-hairline bg-surface-soft px-3.5 py-1.5 text-caption text-ink",
        className,
      )}
      {...props}
    >
      <span aria-hidden className={cx("size-2 rounded-full", dotClass[tone])} />
      <span>{children}</span>
    </span>
  );
}

export type ConversationCardProps = {
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
};

/** Contenedor elevado de conversación: hilo de mensajes arriba y compositor separado abajo. */
export function ConversationCard({ children, footer, className }: ConversationCardProps) {
  return (
    <div
      className={cx(
        "flex min-w-0 flex-col overflow-hidden rounded-md border border-hairline bg-canvas shadow-float",
        className,
      )}
    >
      <div className="min-w-0 flex-1">{children}</div>
      {footer && (
        <div className="min-w-0 border-t border-hairline bg-canvas px-4 py-4 sm:px-6">{footer}</div>
      )}
    </div>
  );
}

export type MessageListProps = HTMLAttributes<HTMLUListElement> & {
  ref?: Ref<HTMLUListElement>;
};

/** Lista cronológica de burbujas de conversación con desplazamiento vertical suave. */
export function MessageList({ className, ref, ...props }: MessageListProps) {
  return (
    <ul
      ref={ref}
      className={cx(
        "flex min-h-72 max-h-[55vh] flex-col gap-5 overflow-y-auto px-4 py-6 sm:px-6",
        className,
      )}
      {...props}
    />
  );
}

export type MessageItemProps = {
  sender: string;
  timestamp: ReactNode;
  body: string;
  /** Los mensajes propios van alineados a la derecha con fondo suave; los del otro participante, a la izquierda con borde. */
  own?: boolean;
  className?: string;
};

/** Burbuja individual de mensaje con metadatos (remitente · hora) debajo. */
export function MessageItem({ sender, timestamp, body, own = false, className }: MessageItemProps) {
  return (
    <li
      className={cx("flex min-w-0 flex-col gap-1.5", own ? "items-end" : "items-start", className)}
    >
      <div
        className={cx(
          "max-w-[85%] min-w-0 rounded-md px-4 py-3 text-body-sm text-ink sm:max-w-[75%]",
          own ? "bg-surface-soft" : "border border-hairline bg-canvas",
        )}
      >
        <p className="min-w-0 break-words whitespace-pre-wrap">{body}</p>
      </div>
      <p
        className={cx(
          "flex max-w-[85%] flex-wrap items-center gap-1.5 text-caption-sm text-muted sm:max-w-[75%]",
          own ? "justify-end text-right" : "justify-start text-left",
        )}
      >
        <span className="break-words">{sender}</span>
        <span aria-hidden>·</span>
        <span className="shrink-0">{timestamp}</span>
      </p>
    </li>
  );
}

export type MessageComposerProps = {
  label: string;
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  submitLabel?: string;
  sendingLabel?: string;
  sending?: boolean;
  error?: string;
  counter?: string;
  className?: string;
};

/** Barra inferior de redacción con campo en línea y botón primario alineado a la derecha. */
export function MessageComposer({
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  submitLabel = "Enviar mensaje",
  sendingLabel = "Enviando…",
  sending = false,
  error,
  counter,
  className,
}: MessageComposerProps) {
  const inputId = useId();
  const errorId = `${inputId}-error`;

  return (
    <form noValidate onSubmit={onSubmit} className={cx("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <input
          id={inputId}
          type="text"
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={cx(
            "h-12 w-full min-w-0 flex-1 rounded-sm border bg-canvas px-4 text-body-md text-ink outline-none transition-shadow placeholder:text-muted",
            "focus:border-ink focus:shadow-[inset_0_0_0_1px_var(--color-ink)]",
            "disabled:cursor-not-allowed disabled:bg-surface-soft disabled:text-muted-soft",
            error
              ? "border-error shadow-[inset_0_0_0_1px_var(--color-error)] focus:border-error focus:shadow-[inset_0_0_0_1px_var(--color-error)]"
              : "border-hairline",
          )}
        />
        <Button type="submit" disabled={sending} className="w-full shrink-0 sm:w-auto">
          {sending ? sendingLabel : submitLabel}
        </Button>
      </div>
      {(error || counter) && (
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
          {error ? (
            <p id={errorId} className="text-body-sm text-error">
              {error}
            </p>
          ) : (
            <span />
          )}
          {counter && <span className="shrink-0 text-caption-sm text-muted">{counter}</span>}
        </div>
      )}
    </form>
  );
}
