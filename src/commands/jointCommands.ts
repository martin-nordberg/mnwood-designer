/** Joint commands [JOIN-01, JOIN-06]: add a joint (with its own parameter family), remove one. */

import type {
  FaceName,
  InstId,
  JointFamilyId,
  JointId,
  JointTypeId,
  Model,
} from "../model/types.ts";
import { defineCommand } from "./command.ts";

export interface AddJointArgs {
  type: JointTypeId;
  host: { inst: InstId; face: FaceName };
  guest: { inst: InstId; face: FaceName };
  /** Share an existing family (duplicated joints) [DUP-08]. */
  family?: JointFamilyId;
  ids?: { joint: JointId; family: JointFamilyId };
}

const name = (m: Model, id: InstId) => m.instances[id]?.name ?? "part";

export const addJoint = defineCommand<AddJointArgs>({
  id: "joint.add",
  label: (a, m) => `Join ${name(m, a.guest.inst)} to ${name(m, a.host.inst)}`,
  apply(draft, args, ctx) {
    if (!draft.instances[args.host.inst] || !draft.instances[args.guest.inst])
      return { error: "The part is missing." };
    if (draft.instances[args.host.inst]?.locked || draft.instances[args.guest.inst]?.locked)
      return { error: "Unlock the parts before joining them." };
    const same = Object.values(draft.joints).find(
      (j) =>
        (j.host.inst === args.host.inst &&
          j.guest.inst === args.guest.inst &&
          j.host.face === args.host.face) ||
        (j.host.inst === args.guest.inst &&
          j.guest.inst === args.host.inst &&
          j.host.face === args.guest.face),
    );
    if (same) return { error: "These parts are already joined there." };
    let family = args.family;
    if (!family || draft.jointFamilies[family]?.type !== args.type) {
      family = args.ids?.family ?? ctx.newId();
      draft.jointFamilies[family] = { id: family, type: args.type, params: {} };
    }
    const id = args.ids?.joint ?? ctx.newId();
    draft.joints[id] = {
      id,
      type: args.type,
      familyId: family,
      host: { ...args.host },
      guest: { ...args.guest },
    };
    return undefined;
  },
});

export const removeJoints = defineCommand<{ joints: JointId[] }>({
  id: "joint.remove",
  label: (a) => (a.joints.length === 1 ? "Delete joint" : `Delete ${a.joints.length} joints`),
  apply(draft, args) {
    for (const id of args.joints) delete draft.joints[id];
    const used = new Set(Object.values(draft.joints).map((j) => j.familyId));
    for (const f of Object.keys(draft.jointFamilies))
      if (!used.has(f)) delete draft.jointFamilies[f];
    return undefined;
  },
});
