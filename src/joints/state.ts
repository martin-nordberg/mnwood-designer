/** A joint as the model stands: its contact, whether it's valid, and its resolved parameters. */

import type { Joint, Model } from "../model/types.ts";
import type { Contact } from "./contact.ts";
import { jointContact } from "./overlap.ts";
import { type JointCtx, type Resolved, resolveParams } from "./params.ts";
import { JOINT_TYPES } from "./registry.ts";

export type JointState =
  { ok: true; contact: Contact; ctx: JointCtx; resolved: Resolved } | { ok: false; reason: string };

export function jointState(model: Model, joint: Joint): JointState {
  const found = jointContact(joint.type, model, joint.host.inst, joint.guest.inst, {
    host: joint.host.face,
    guest: joint.guest.face,
  });
  if (!found.ok) return found;
  const family = model.jointFamilies[joint.familyId];
  const check = JOINT_TYPES[joint.type].validPlacement(found.contact, model, family?.params);
  if (!check.ok) return check;
  const ctx: JointCtx = {
    contact: found.contact,
    units: model.settings.units,
    fitClearance: model.settings.fitClearance,
  };
  return {
    ok: true,
    contact: found.contact,
    ctx,
    resolved: resolveParams(joint.type, family?.params ?? {}, ctx),
  };
}
