/**
 * Dirty tracking (design §7.4): which instances a set of patches can change. That covers the
 * instance itself, everything sharing its definition or link group, and both sides of every
 * joint touching any of them (a move changes the contact region on the partner), and the other
 * guests of an affected host (their tenons may be mitered against each other).
 */

import type { Patch } from "immer";
import type { InstId, Model } from "../model/types.ts";

/** Settings that change geometry; the rest (opacity, text size…) don't. */
const GEOMETRY_SETTINGS = new Set(["units", "fitClearance", "easeEdges"]);

export function affectedInstances(
  prev: Model,
  next: Model,
  patches: readonly Patch[],
): Set<InstId> | "all" {
  const direct = new Set<InstId>();
  for (const p of patches) {
    const [root, id, field] = p.path as (string | number)[];
    if (root === undefined) return "all";
    if (root === "settings") {
      if (id === undefined || GEOMETRY_SETTINGS.has(String(id))) return "all";
      continue;
    }
    if (id === undefined) {
      if (
        ["instances", "definitions", "linkGroups", "joints", "jointFamilies"].includes(String(root))
      )
        return "all";
      continue;
    }
    const key = String(id);
    for (const m of [prev, next]) {
      switch (root) {
        case "instances":
          // Names, labels, visibility and cut-list flags don't change geometry.
          if (
            field === "name" ||
            field === "label" ||
            field === "visible" ||
            field === "locked" ||
            field === "inCutList" ||
            field === "opacity"
          )
            break;
          if (m.instances[key]) direct.add(key);
          else if (m === prev) direct.add(key); // removed: report it
          break;
        case "definitions":
          if (field === "notes" || field === "finish" || field === "material" || field === "grain")
            break;
          for (const inst of Object.values(m.instances))
            if (inst.defId === key) direct.add(inst.id);
          break;
        case "linkGroups":
          for (const inst of Object.values(m.instances))
            if (inst.link?.groupId === key) direct.add(inst.id);
          break;
        case "joints": {
          const j = m.joints[key];
          if (j) {
            direct.add(j.host.inst);
            direct.add(j.guest.inst);
          }
          break;
        }
        case "jointFamilies":
          for (const j of Object.values(m.joints))
            if (j.familyId === key) {
              direct.add(j.host.inst);
              direct.add(j.guest.inst);
            }
          break;
      }
    }
  }
  // Joint partners of everything touched, in either model.
  const out = new Set(direct);
  for (const m of [prev, next])
    for (const j of Object.values(m.joints)) {
      if (direct.has(j.host.inst)) out.add(j.guest.inst);
      if (direct.has(j.guest.inst)) out.add(j.host.inst);
    }
  // Tenons sharing a host are mitered against each other [JOIN-10]: every guest of an affected
  // host may change too.
  const hosts = new Set(out);
  for (const m of [prev, next])
    for (const j of Object.values(m.joints)) if (hosts.has(j.host.inst)) out.add(j.guest.inst);
  return out;
}
