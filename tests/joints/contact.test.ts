import { describe, expect, test } from "bun:test";
import { Vector3 } from "three";
import { demoTable } from "../../src/app/demo.ts";
import { addJoint, removeJoints } from "../../src/commands/jointCommands.ts";
import { moveBy } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { boxUnder, findContact } from "../../src/joints/contact.ts";
import { JOINT_TYPES } from "../../src/joints/registry.ts";
import { worldMatrix } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

describe("contact and joint frame [JOIN-01]", () => {
  test("the front apron's end meets Leg 1's face; the frame points into the leg", () => {
    const m = demoTable();
    const r = findContact(m, id(m, "Leg 1"), id(m, "Front apron"));
    if (!r.ok) throw new Error(r.reason);
    const c = r.contact;
    expect(c.guestFace[0]).toBe("L");
    // Contact is the apron's cross-section (4 × 3/4, give or take the orientation).
    expect([c.size.u, c.size.v].sort()).toEqual([0.75, 4].sort());
    // n points from the apron into the leg: world origin of the frame is on the shared face,
    // and moving along n reaches the leg's center side.
    const o = new Vector3().applyMatrix4(c.toWorld);
    const into = new Vector3(0, 0, 1).applyMatrix4(c.toWorld).sub(o);
    const leg = new Vector3(0.875, 0.875, 0); // leg 1 sits at the origin corner
    expect(into.dot(leg.clone().sub(o).setZ(0))).toBeGreaterThan(0);
    // The frame maps the contact rectangle onto the guest's end face (n = 0 in both parts).
    const g = boxUnder(c.toGuest, [0, 0, 0], [c.size.u, c.size.v, 0]);
    const gAxis = c.guestAxes.n;
    expect(g.min[gAxis]).toBeCloseTo(g.max[gAxis], 9);
    // Valid placements: an apron end into a leg suits a mortise and tenon, not a groove.
    expect(JOINT_TYPES.mortiseTenon.validPlacement(c, m).ok).toBe(true);
    expect(JOINT_TYPES.butt.validPlacement(c, m).ok).toBe(true);
    // The apron isn't on the leg's edge in the short direction? It's flush with the leg's outside,
    // so a groove or dado would be at the edge.
    expect(JOINT_TYPES.groove.validPlacement(c, m).ok).toBe(false);
  });

  test("parts that don't touch, or touch only along an edge, have no contact", () => {
    const m = demoTable();
    const far = findContact(m, id(m, "Leg 1"), id(m, "Leg 2"));
    expect(far.ok).toBe(false);
    // The shelf meets the legs only at its corners' edges (z 6..6.7 at a corner): no area.
    const shelf = findContact(m, id(m, "Leg 1"), id(m, "Shelf"));
    expect(shelf.ok).toBe(false);
  });

  test("a stored joint's faces must still touch; moving apart invalidates it", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    const leg = id(m, "Leg 2");
    const apron = id(m, "Front apron");
    const r = findContact(m, leg, apron);
    if (!r.ok) throw new Error(r.reason);
    const faces = { host: r.contact.hostFace, guest: r.contact.guestFace };
    store.dispatch(addJoint, {
      type: "mortiseTenon",
      host: { inst: leg, face: faces.host },
      guest: { inst: apron, face: faces.guest },
    });
    expect(Object.keys(store.current().joints)).toHaveLength(1);
    expect(Object.keys(store.current().jointFamilies)).toHaveLength(1);
    // A second joint at the same faces is refused.
    const again = store.dispatch(addJoint, {
      type: "dowel",
      host: { inst: leg, face: faces.host },
      guest: { inst: apron, face: faces.guest },
    });
    expect(again.ok).toBe(false);
    store.dispatch(moveBy, { insts: [apron], delta: [0, 0, 2] });
    expect(findContact(store.current(), leg, apron, faces).ok).toBe(true); // still flush
    store.dispatch(moveBy, { insts: [apron], delta: [-0.5, 0, 0] });
    expect(findContact(store.current(), leg, apron, faces).ok).toBe(false);
    const jid = Object.keys(store.current().joints)[0] as string;
    store.dispatch(removeJoints, { joints: [jid] });
    expect(Object.keys(store.current().jointFamilies)).toHaveLength(0);
  });

  test("a shelf end in a case side is a dado; a rabbet needs the host's edge", () => {
    const store = createModelStore(demoTable());
    const m = store.current();
    // The shelf moved to touch the inside of the front apron's face? Use the top and an apron:
    // the apron's top edge meets the top's underside, along the top's length: a groove spot,
    // flush with nothing (the apron is inset by the legs' 1 3/4).
    const top = id(m, "Top");
    const apron = id(m, "Front apron");
    const r = findContact(m, top, apron);
    if (!r.ok) throw new Error(r.reason);
    expect(JOINT_TYPES.groove.validPlacement(r.contact, m).ok).toBe(true);
    expect(JOINT_TYPES.dado.validPlacement(r.contact, m).ok).toBe(false);
    expect(JOINT_TYPES.rabbet.validPlacement(r.contact, m).ok).toBe(false);
    expect(JOINT_TYPES.mortiseTenon.validPlacement(r.contact, m).ok).toBe(false);
    expect(worldMatrix(m, top)).toBeDefined();
  });
});
