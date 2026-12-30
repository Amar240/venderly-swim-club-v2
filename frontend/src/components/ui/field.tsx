import type { ComponentProps, Ref } from "react";
import { Input } from "./input";
import { Label } from "./label";

type FieldProps = Omit<ComponentProps<"input">, "ref"> & {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  inputRef?: Ref<HTMLInputElement>;
};

/** A labelled input with its hint and error wired up for screen readers. */
export const Field = ({ id, label, hint, error, inputRef, ...inputProps }: FieldProps) => (
  <div className="space-y-2">
    <Label htmlFor={id}>{label}</Label>
    <Input
      {...inputProps}
      id={id}
      ref={inputRef}
      aria-invalid={error ? true : undefined}
      aria-describedby={[hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined}
    />
    {hint ? (
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {hint}
      </p>
    ) : null}
    {/* Keeps its height when empty, so an error on blur cannot move a button mid-click. */}
    <p id={`${id}-error`} role="alert" className="min-h-5 text-sm text-destructive">
      {error}
    </p>
  </div>
);
