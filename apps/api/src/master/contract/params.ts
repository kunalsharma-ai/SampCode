// Copied as it is from SampConsole (packages/contract/src). Change it there first.
import type { CommandDefinition, Scalar } from './index';

/** Checks a command's input against its definition. Used by the gateway before sending, and usable by applications too. */
export function checkParams(
  def: CommandDefinition,
  input: Record<string, Scalar>,
): { ok: true; params: Record<string, Scalar> } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const params: Record<string, Scalar> = {};
  const known = new Set(def.fields.map((f) => f.key));
  for (const k of Object.keys(input)) if (!known.has(k)) errors[k] = 'This field is not part of the command';
  for (const f of def.fields) {
    const v = input[f.key];
    if (v === undefined || v === null || v === '') {
      if (f.required) errors[f.key] = `${f.label} is required`;
      continue;
    }
    if (f.kind === 'number') {
      if (typeof v !== 'number' || !Number.isFinite(v)) errors[f.key] = `${f.label} must be a number`;
      else if (f.min !== undefined && v < f.min) errors[f.key] = `${f.label} must be at least ${f.min}`;
      else if (f.max !== undefined && v > f.max) errors[f.key] = `${f.label} must be at most ${f.max}`;
    } else if (f.kind === 'boolean') {
      if (typeof v !== 'boolean') errors[f.key] = `${f.label} must be yes or no`;
    } else if (typeof v !== 'string') errors[f.key] = `${f.label} must be text`;
    else if (f.kind === 'multiselect' && v.split(',').some((x) => !f.options?.some((o) => o.value === x)))
      errors[f.key] = `${f.label} has a choice that does not exist`;
    else if (f.kind === 'select' && f.options && !f.options.some((o) => o.value === v))
      errors[f.key] = `${f.label} is not one of the choices`;
    else if (f.kind === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))))
      errors[f.key] = `${f.label} must be a date`;
    if (!errors[f.key]) params[f.key] = v;
  }
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, params };
}
