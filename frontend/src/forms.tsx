import { useState, type FormEvent } from "react";
import { Button } from "./components/ui/button";
import { err } from "./state";
export function Form({
  children,
  submit,
  label,
  disabled = false,
}: {
  children?: React.ReactNode;
  submit: (v: Record<string, string>) => Promise<void>;
  label: string;
  disabled?: boolean;
}) {
  const [busy, B] = useState(false),
    [error, E] = useState("");
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || disabled) return;
    B(true);
    E("");
    try {
      await submit(
        Object.fromEntries(new FormData(e.currentTarget)) as Record<
          string,
          string
        >,
      );
    } catch (x) {
      E(err(x));
    } finally {
      B(false);
    }
  }
  return (
    <form className="form" onSubmit={send}>
      {children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <Button disabled={busy || disabled}>
        {busy ? "Please wait…" : label}
      </Button>
    </form>
  );
}
export function Field({
  name,
  label,
  type = "text",
  required = true,
  defaultValue,
  minLength,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  defaultValue?: string;
  minLength?: number;
}) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        required={required}
        defaultValue={defaultValue}
        minLength={minLength}
      />
    </label>
  );
}
