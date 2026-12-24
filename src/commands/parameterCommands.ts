/**
 * Model parameter commands [PARAM-05]. Every change re-evaluates the size and position fields
 * bound to expressions, stretching and moving those parts, in the same undo step.
 */

import type { Draft } from "immer";
import { renameIn, resolveParameters, usesOf } from "../model/parameters.ts";
import { isParameterName, parseLength } from "../model/parse.ts";
import { bodySize, resolvedPlacement } from "../model/transforms.ts";
import type { Model, ModelParameter, Vec3 } from "../model/types.ts";
import { type CommandCtx, type CommandError, defineCommand } from "./command.ts";
import { moveTo } from "./partCommands.ts";
import { stretchFace } from "./propagate.ts";

const AXES = ["L", "W", "T"] as const;
const COORDS = ["x", "y", "z"] as const;

/** Re-evaluate every bound field and apply the ones whose value changed. */
export function reapplyBindings(draft: Draft<Model>, ctx: CommandCtx): undefined | CommandError {
  const model = draft as unknown as Model;
  const { values } = resolveParameters(model.parameters ?? [], model);
  const units = model.settings.units;
  // Sizes first (one instance per definition: the size is shared), then positions.
  const seen = new Set<string>();
  for (const inst of Object.values(model.instances)) {
    const def = model.definitions[inst.defId];
    if (!def?.exprs || seen.has(def.id)) continue;
    seen.add(def.id);
    for (const [i, axis] of AXES.entries()) {
      const expr = def.exprs[axis];
      if (!expr) continue;
      const r = parseLength(expr, units, values);
      if (!r.ok) return { error: `${inst.name}, ${axis}: ${r.message}` };
      if (r.value <= 0) return { error: `${inst.name}, ${axis}: ${expr} must be more than zero` };
      if (Math.abs(r.value - (bodySize(def)[i] ?? 0)) < 1e-9) continue;
      const err = stretchFace.apply(
        draft,
        { inst: inst.id, face: `${axis}+`, value: r.value, expr },
        ctx,
      );
      if (err) return { error: `${inst.name}: ${err.error}` };
    }
  }
  for (const inst of Object.values(model.instances)) {
    if (!inst.exprs) continue;
    const now = resolvedPlacement(model, inst).position;
    const next: Vec3 = [...now];
    for (const [k, c] of COORDS.entries()) {
      const expr = inst.exprs[c];
      if (!expr) continue;
      const r = parseLength(expr, units, values);
      if (!r.ok) return { error: `${inst.name}, ${c.toUpperCase()}: ${r.message}` };
      next[k] = r.value + (model.ucsOrigin[k] ?? 0);
    }
    if (next.every((v, k) => Math.abs(v - (now[k] ?? 0)) < 1e-9)) continue;
    const err = moveTo.apply(
      draft,
      { inst: inst.id, position: next, exprs: { ...inst.exprs } },
      ctx,
    );
    if (err) return { error: `${inst.name}: ${err.error}` };
  }
  return undefined;
}

function check(model: Model, params: ModelParameter[], name: string): undefined | CommandError {
  const e = resolveParameters(params, model).errors[name];
  return e ? { error: `${name}: ${e}` } : undefined;
}

export const addParameter = defineCommand<ModelParameter>({
  id: "param.add",
  label: (a) => `Add parameter ${a.name}`,
  apply(draft, args) {
    const params = draft.parameters ?? [];
    if (!isParameterName(args.name))
      return { error: "A name starts with a letter and has only letters, digits and _." };
    if (params.some((p) => p.name === args.name))
      return { error: `There is already a ${args.name}.` };
    const next = [...params, { ...args }];
    const err = check(draft as Model, next, args.name);
    if (err) return err;
    draft.parameters = next;
    return undefined;
  },
});

/** Rename a parameter (every use is renamed too) or change its expression. */
export const updateParameter = defineCommand<{ name: string; next: Partial<ModelParameter> }>({
  id: "param.update",
  label: (a) => `Change parameter ${a.next.name ?? a.name}`,
  apply(draft, args, ctx) {
    const params = (draft.parameters ?? []) as ModelParameter[];
    const i = params.findIndex((p) => p.name === args.name);
    const p = params[i];
    if (!p) return { error: `There is no parameter ${args.name}.` };
    const name = args.next.name ?? p.name;
    if (name !== p.name) {
      if (!isParameterName(name))
        return { error: "A name starts with a letter and has only letters, digits and _." };
      if (params.some((q) => q.name === name)) return { error: `There is already a ${name}.` };
    }
    const rename = (e: string) => (name === p.name ? e : renameIn(e, p.name, name));
    const next = params.map((q, k) =>
      k === i ? { name, expr: args.next.expr ?? q.expr } : { ...q, expr: rename(q.expr) },
    );
    const err = check(draft as Model, next, name);
    if (err) return err;
    draft.parameters = next;
    if (name !== p.name) {
      for (const d of Object.values(draft.definitions))
        for (const a of AXES) if (d.exprs?.[a]) d.exprs[a] = rename(d.exprs[a] ?? "");
      for (const n of Object.values(draft.instances))
        for (const c of COORDS) if (n.exprs?.[c]) n.exprs[c] = rename(n.exprs[c] ?? "");
    }
    return reapplyBindings(draft, ctx);
  },
});

export const removeParameter = defineCommand<{ name: string }>({
  id: "param.remove",
  label: (a) => `Delete parameter ${a.name}`,
  apply(draft, args) {
    const used = usesOf(draft as Model, args.name);
    if (used.length) return { error: `${args.name} is used by ${used.join(", ")}.` };
    const params = draft.parameters ?? [];
    if (!params.some((p) => p.name === args.name))
      return { error: `There is no parameter ${args.name}.` };
    draft.parameters = params.filter((p) => p.name !== args.name);
    return undefined;
  },
});
