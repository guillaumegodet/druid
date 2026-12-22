/**
 * @file formActions.ts
 * @description Actions of the assistant (lib/pageAgent.ts) on a form of a screen, from the description of its fields:
 * `fillFormAction` prefills several fields at once, all or nothing, without saving. Every value goes through the reader
 * of its field (the same checks as the imports and the form); a field locked by its source (LDAP) is refused; the value
 * of a personal field (date of birth, FTE) is never sent back to the model (D16 of the assistant plan).
 */
import { z } from 'zod';
import { flashHighlight, pageAction, type PageAction } from '../pageAgent';

export interface FormField {
  /** Parameter given to the model (`orcid`, `start`). */
  arg: string;
  /** Key of the field in the form state and in the outputs (`orcid`, `startDate`). */
  key: string;
  /** Parameter schema, without `.optional()` (added here). */
  schema: z.ZodType;
  /** The form value from the model's; throws (English message) when it is not valid for the field. */
  read: (raw: never) => unknown;
  /** Why the field cannot be changed here (« comes from LDAP »), or nothing. */
  locked?: () => string | undefined;
  /** Personal data: filled, but its value never goes back to the model. */
  personal?: boolean;
}

export interface FillFormOptions {
  name: string;
  /** Readable name of the action, in the interface language. */
  label: string;
  /** What the action fills, for the model (English); the kit adds how values are checked and that nothing is saved. */
  description: string;
  fields: FormField[];
  /** Current values of the form, by field key. */
  current: () => Record<string, unknown>;
  /** Writes values into the form (not saved), by field key. */
  apply: (patch: Record<string, unknown>) => void;
  /** Checks across fields once each value is read (an end before a start); throws to fill nothing. */
  validate?: (patch: Record<string, unknown>, current: Record<string, unknown>) => void;
  /** Text of the change banner, in the interface language (« identifiers prefilled — not saved »). */
  changed: string;
  /** Elements outlined after the fill (the fields, the Save button). */
  highlight?: string[];
}

const NOT_SAVED = 'Prefilled in the form, NOT saved: the user checks the form and clicks Save.';
const HIDDEN = '(filled, value not shown)';

const isEmpty = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && !value.trim());

/** The values of a patch as the model may see them: personal ones replaced by a mark. */
function shown(patch: Record<string, unknown>, personal: Set<string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, personal.has(k) ? HIDDEN : v]));
}

/** An action that prefills fields of a form, all or nothing, and can be undone from the banner. */
export function fillFormAction(o: FillFormOptions): PageAction {
  const params = z.object(Object.fromEntries(o.fields.map((f) => [f.arg, f.schema.optional()])));
  const personal = new Set(o.fields.filter((f) => f.personal).map((f) => f.key));
  return pageAction({
    name: o.name,
    label: o.label,
    description: `${o.description} If a value is invalid, nothing is filled. ${NOT_SAVED}`,
    kind: 'prefill',
    params,
    run: (args: Record<string, unknown>) => {
      const patch: Record<string, unknown> = {};
      const errors: string[] = [];
      for (const field of o.fields) {
        const raw = args[field.arg];
        if (isEmpty(raw) || (Array.isArray(raw) && !raw.length)) continue;
        const locked = field.locked?.();
        if (locked) { errors.push(`${field.arg}: ${locked}`); continue; }
        try {
          patch[field.key] = field.read(raw as never);
        } catch (err) {
          errors.push((err as Error).message);
        }
      }
      if (errors.length) throw new Error(`nothing filled: ${errors.join('; ')}`);
      const keys = Object.keys(patch);
      if (!keys.length) throw new Error(`nothing to fill: give at least one of ${o.fields.map((f) => f.arg).join(', ')}`);
      const current = o.current();
      o.validate?.(patch, current);
      const before = Object.fromEntries(keys.map((k) => [k, current[k]]));
      const replaced = keys.filter((k) => !isEmpty(before[k]) && before[k] !== patch[k]);
      o.apply(patch);
      o.highlight?.forEach((target) => flashHighlight(target));
      return {
        output: {
          prefilled: shown(patch, personal),
          ...(replaced.length ? { replaced: shown(Object.fromEntries(replaced.map((k) => [k, before[k]])), personal) } : {}),
          saved: false,
        },
        change: o.changed,
        undo: () => o.apply(before),
      };
    },
  });
}
