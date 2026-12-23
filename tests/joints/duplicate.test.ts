import { describe, expect, test } from "bun:test";
import { demoTable } from "../../src/app/demo.ts";
import { addJoint } from "../../src/commands/jointCommands.ts";
import {
  duplicateLinked,
  makeUnique,
  mirrorParts,
  moveRotateMatrix,
} from "../../src/commands/linkCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import { findContact } from "../../src/joints/contact.ts";
import { jointsToCopy } from "../../src/joints/duplicate.ts";
import { matrixToAffine } from "../../src/model/transforms.ts";
import type { Model } from "../../src/model/types.ts";

const id = (m: Model, name: string) =>
  Object.values(m.instances).find((i) => i.name === name)?.id as string;

function joined() {
  const store = createModelStore(demoTable());
  const m = store.current();
  const c = findContact(m, id(m, "Leg 1"), id(m, "Front apron"));
  if (!c.ok) throw new Error(c.reason);
  store.dispatch(addJoint, {
    type: "mortiseTenon",
    host: { inst: id(m, "Leg 1"), face: c.contact.hostFace },
    guest: { inst: id(m, "Front apron"), face: c.contact.guestFace },
  });
  return store;
}

describe("joint duplication [DUP-08]", () => {
  test("a copy that still touches the untouched partner is offered the joint, sharing its family", () => {
    const store = joined();
    const m = store.current();
    const apron = id(m, "Front apron");
    store.dispatch(duplicateLinked, {
      insts: [apron],
      transform: matrixToAffine(moveRotateMatrix([0, 0, -10])),
      ids: { [apron]: "copy" },
    });
    const offers = jointsToCopy(store.current(), { [apron]: "copy" });
    expect(offers).toHaveLength(1);
    expect(offers[0]?.host.inst).toBe(id(m, "Leg 1"));
    expect(offers[0]?.guest.inst).toBe("copy");
    expect(offers[0]?.family).toBe(Object.values(m.joints)[0]?.familyId as string);
    for (const o of offers) store.dispatch(addJoint, o);
    expect(new Set(Object.values(store.current().joints).map((j) => j.familyId)).size).toBe(1);
    // Offered once only.
    expect(jointsToCopy(store.current(), { [apron]: "copy" })).toEqual([]);
  });

  test("a copy that no longer touches gets no offer; parts mirrored together keep their joint", () => {
    const store = joined();
    const m = store.current();
    const apron = id(m, "Front apron");
    const leg = id(m, "Leg 1");
    // Make Leg 1 unique so mirroring it doesn't add to the four-leg group's own pattern.
    store.dispatch(makeUnique, { inst: leg });
    store.dispatch(duplicateLinked, {
      insts: [apron],
      transform: matrixToAffine(moveRotateMatrix([0, -5, 0])),
      ids: { [apron]: "far" },
    });
    expect(jointsToCopy(store.current(), { [apron]: "far" })).toEqual([]);
    const mirror = mirrorParts([leg, apron], [0, -10, 0], [0, 1, 0], {
      [leg]: "leg'",
      [apron]: "apron'",
    });
    store.dispatch(mirror.command, mirror.args);
    const offers = jointsToCopy(store.current(), { [leg]: "leg'", [apron]: "apron'" });
    expect(offers.map((o) => [o.host.inst, o.guest.inst])).toEqual([["leg'", "apron'"]]);
  });
});
