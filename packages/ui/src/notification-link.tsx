import type { AnchorHTMLAttributes, Ref } from "react";
import { Bell } from "./icons";
import { cx, focusRing } from "./utils";

export type NotificationLinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & {
  ref?: Ref<HTMLAnchorElement>;
  /** Avisos sin leer; con 0 no se pinta nada. */
  count: number;
};

/**
 * Campana con el número de avisos sin leer, para la barra superior. Solo aparece si hay
 * pendientes. Con TanStack Router: `createLink(NotificationLink)`.
 */
export function NotificationLink({ count, className, ref, ...props }: NotificationLinkProps) {
  if (count <= 0) return null;
  const label = count === 1 ? "1 aviso sin leer" : `${count} avisos sin leer`;
  return (
    <a
      ref={ref}
      className={cx(
        "relative inline-flex size-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-surface-soft",
        focusRing,
        className,
      )}
      {...props}
    >
      <span className="sr-only">{label}</span>
      <Bell aria-hidden className="size-5" />
      <span
        aria-hidden
        className="absolute top-1 right-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-badge text-on-primary"
      >
        {count > 99 ? "99+" : count}
      </span>
    </a>
  );
}
