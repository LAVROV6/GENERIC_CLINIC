import { useState } from 'react';

/** Minimal form state helper: values, per-field errors, and a typed setter. */
export function useForm<T extends Record<string, unknown>>(initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = <K extends keyof T>(k: K, v: T[K]) => {
    setValues((x) => ({ ...x, [k]: v }));
    if (errors[k as string]) setErrors((e) => { const n = { ...e }; delete n[k as string]; return n; });
  };
  /** Props for a text-like input bound to a field. */
  const bind = (k: keyof T) => ({
    value: (values[k] ?? '') as string,
    onChange: (e: { target: { value: string } }) => set(k, e.target.value as T[keyof T]),
  });
  return { values, setValues, set, bind, errors, setErrors, reset: () => { setValues(initial); setErrors({}); } };
}
