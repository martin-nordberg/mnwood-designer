import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { addJoint } from "../../src/commands/jointCommands.ts";
import { resetJointParams, setJointParam, setSize } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { findContact } from "../../src/joints/contact.ts";
import { jointState } from "../../src/joints/state.ts";
import type { Model } from "../../src/model/types.ts";

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

function tableWithJoint(type: "mortiseTenon" | "dowel") {
  const store = createModelStore(demoTable());
  const m = store.current();
  const leg = id(m, "Leg 2");
  const apron = id(m, "Front apron");
  const c = findContact(m, leg, apron);
  if (!c.ok) throw new Error(c.reason);
  store.dispatch(addJoint, {
    type,
    host: { inst: leg, face: c.contact.hostFace },
    guest: { inst: apron, face: c.contact.guestFace },
  });
  const joint = Object.values(store.current().joints)[0];
  if (!joint) throw new Error("no joint");
  return { store, joint, apron };
}

describe("joint parameters [JOIN-02, JOIN-03, JOIN-08, PROP-03]", () => {
  test("a tenon's defaults follow the rules of thumb and snap to a mortise chisel", () => {
    const { store, joint } = tableWithJoint("mortiseTenon");
    const st = jointState(store.current(), joint);
    if (!st.ok) throw new Error(st.reason);
    // 3/4 apron: a third is 1/4, a chisel size. 4″ wide less 3/8 shoulders; 5 × 1/4 long
    // (under two-thirds of the 1 3/4 leg).
    expect(st.resolved.values).toMatchObject({
      thickness: 0.25,
      width: 3.25,
      length: 1.125,
      haunch: false,
    });
    expect(st.resolved.unmatched).toEqual([]);
  });

  test("auto values follow the stock; a pinned one stays and is marked when it's no tool size", () => {
    const { store, joint, apron } = tableWithJoint("mortiseTenon");
    store.dispatch(setSize, { inst: apron, axis: "T", value: 1.125, fixed: "+" });
    const st = jointState(store.current(), joint);
    if (!st.ok) throw new Error(st.reason);
    expect(st.resolved.values.thickness).toBeCloseTo(0.375, 9); // a third of 1 1/8
    store.dispatch(setJointParam, {
      family: joint.familyId,
      key: "thickness",
      value: { value: 0.3 },
    });
    const pinned = jointState(store.current(), joint);
    if (!pinned.ok) throw new Error(pinned.reason);
    expect(pinned.resolved.values.thickness).toBe(0.3);
    expect(pinned.resolved.unmatched).toEqual(["thickness"]);
    expect(pinned.resolved.auto.thickness).toBe(false);
    store.dispatch(resetJointParams, { family: joint.familyId });
    const reset = jointState(store.current(), joint);
    expect(reset.ok && reset.resolved.values.thickness).toBeCloseTo(0.375, 9);
  });

  test("dowels: a stock diameter and length, and a count from the joint's width", () => {
    const { store, joint } = tableWithJoint("dowel");
    const st = jointState(store.current(), joint);
    if (!st.ok) throw new Error(st.reason);
    // Half of 3/4 is 3/8; lengths for 3/8 are 1 1/2 and 2: two-thirds of the leg (1.17) × 2
    // allows 2. A 4″ apron end takes one dowel per 3″, at least two.
    expect(st.resolved.values).toMatchObject({ diameter: 0.375, length: 2, count: 2 });
  });
});
