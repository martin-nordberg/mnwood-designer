/**
 * Named model parameters [PARAM-05]: `case_width = 30`, `stock = 3/4`, `shelf = case_width - 2*stock`.
 * A parameter's expression may use the parameters before it or after it, as long as no chain of
 * references comes back to itself. Size and position fields bound to an expression are
 * re-evaluated whenever a parameter changes (commands/parameterCommands.ts).
 */

import { type NameValues, parseLength } from "./parse.ts";
import type { Model, ModelParameter } from "./types.ts";

export interface ResolvedParameters {
  values: Record<string, number>;
  /** Parameters that couldn't be evaluated, with why. */
  errors: Record<string, string>;
}

const NAME = /[A-Za-z_][A-Za-z0-9_]*/g;

/** The parameter names an expression mentions (units like "in" and "mm" are not names). */
export function namesIn(expr: string, known: ReadonlySet<string>): string[] {
  return [...new Set(expr.match(NAME) ?? [])].filter((n) => known.has(n));
}

/** Evaluate every parameter, in dependency order; a cycle or a bad expression is an error. */
export function resolveParameters(
  params: readonly ModelParameter[],
  model: Pick<Model, "settings">,
): ResolvedParameters {
  const byName = new Map(params.map((p) => [p.name, p]));
  const known = new Set(byName.keys());
  const values: Record<string, number> = {};
  const errors: Record<string, string> = {};
  const state = new Map<string, "visiting" | "done">();
  const visit = (name: string, chain: string[]): void => {
    const st = state.get(name);
    if (st === "done") return;
    if (st === "visiting") {
      const loop = [...chain.slice(chain.indexOf(name)), name].join(" → ");
      for (const n of chain.slice(chain.indexOf(name)))
        errors[n] ??= `Refers back to itself: ${loop}`;
      return;
    }
    state.set(name, "visiting");
    const p = byName.get(name);
    if (!p) return;
    for (const dep of namesIn(p.expr, known)) visit(dep, [...chain, name]);
    state.set(name, "done");
    if (errors[name]) return;
    const bad = namesIn(p.expr, known).find((d) => errors[d]);
    if (bad) {
      errors[name] = `Uses ${bad}, which has an error`;
      return;
    }
    const r = parseLength(p.expr, model.settings.units, values);
    if (r.ok) values[name] = r.value;
    else errors[name] = r.message;
  };
  for (const p of params) visit(p.name, []);
  return { values, errors };
}

/** The values of the model's parameters, for parsing entry fields. */
export function parameterValues(model: Model): NameValues {
  return resolveParameters(model.parameters ?? [], model).values;
}

/** Replace whole-word uses of `from` with `to` in an expression (renaming a parameter). */
export function renameIn(expr: string, from: string, to: string): string {
  return expr.replace(NAME, (w) => (w === from ? to : w));
}

/** Every expression in the model that mentions `name`: parameters and bound fields. */
export function usesOf(model: Model, name: string): string[] {
  const known = new Set([name]);
  const out: string[] = [];
  for (const p of model.parameters ?? [])
    if (p.name !== name && namesIn(p.expr, known).length) out.push(p.name);
  for (const inst of Object.values(model.instances)) {
    const def = model.definitions[inst.defId];
    const exprs = [...Object.values(def?.exprs ?? {}), ...Object.values(inst.exprs ?? {})];
    if (exprs.some((e) => e && namesIn(e, known).length) && !out.includes(inst.name))
      out.push(inst.name);
  }
  return out;
}
