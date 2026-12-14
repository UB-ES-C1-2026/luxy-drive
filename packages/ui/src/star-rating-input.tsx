import { type ReactNode, useId } from "react";
import { Star } from "./icons";
import { cx } from "./utils";

export type StarRatingInputProps = {
  label: string;
  /** 0 mientras no se ha elegido ninguna. */
  value: number;
  onChange: (value: number) => void;
  /** Mensaje de error; marca el grupo como inválido. */
  error?: ReactNode;
  disabled?: boolean;
  className?: string;
};

const stars = [1, 2, 3, 4, 5];

/** Elegir de 1 a 5 estrellas, en ink (nunca amarillas). Son radios nativos: van con flechas. */
export function StarRatingInput({
  label,
  value,
  onChange,
  error,
  disabled = false,
  className,
}: StarRatingInputProps) {
  const name = useId();
  const messageId = `${name}-message`;
  return (
    <fieldset
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? messageId : undefined}
      className={cx("m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0", className)}
    >
      <legend className="mb-1.5 text-caption text-muted">{label}</legend>
      <div className="flex gap-1">
        {stars.map((star) => (
          <label
            key={star}
            className={cx(
              "flex size-11 cursor-pointer items-center justify-center rounded-sm text-star-rating",
              "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            <input
              type="radio"
              name={name}
              value={star}
              checked={value === star}
              disabled={disabled}
              onChange={() => onChange(star)}
              className="sr-only"
            />
            <span className="sr-only">{star === 1 ? "1 estrella" : `${star} estrellas`}</span>
            <Star
              aria-hidden
              className={cx("size-8 stroke-[1.5]", star <= value && "fill-star-rating")}
            />
          </label>
        ))}
      </div>
      {error && (
        <p id={messageId} className="text-body-sm text-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}

/** Puntuación de solo lectura: cinco estrellas, las conseguidas rellenas. */
export function StarRatingValue({ value, className }: { value: number; className?: string }) {
  return (
    <span
      role="img"
      aria-label={value === 1 ? "1 estrella de 5" : `${value} estrellas de 5`}
      className={cx("inline-flex gap-0.5 text-star-rating", className)}
    >
      {stars.map((star) => (
        <Star
          key={star}
          aria-hidden
          className={cx("size-3.5", star <= value && "fill-star-rating")}
        />
      ))}
    </span>
  );
}
