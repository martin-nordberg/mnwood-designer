import { beforeAll, describe, expect, test } from "bun:test";
import { slideGaps } from "../../src/app/hardwareProblems.ts";
import { allowedPair } from "../../src/collision/narrow.ts";
import { addJoint } from "../../src/commands/jointCommands.ts";
import { createPart, setHardwareSize } from "../../src/commands/partCommands.ts";
import { createModelStore } from "../../src/commands/store.ts";
import type { Kernel } from "../../src/geometry/kernel/interface.ts";
import { createManifoldKernel } from "../../src/geometry/kernel/manifold.ts";
import { HARDWARE, hardwareDims, hardwareMaterial } from "../../src/hardware/catalog.ts";
import { jointContributions } from "../../src/joints/contributions.ts";
import { jointContact } from "../../src/joints/overlap.ts";
import { jointState } from "../../src/joints/state.ts";
import { createEmptyModel } from "../../src/model/factory.ts";
import type { InstId, JointTypeId, Model, Vec3 } from "../../src/model/types.ts";
import { cutList } from "../../src/outputs/cutlist.ts";
import { hardwareList, hardwareSizeText } from "../../src/outputs/hardwareList.ts";
import { GeometryService } from "../../src/worker/service.ts";

let kernel: Kernel;
beforeAll(async () => {
  kernel = await createManifoldKernel();
});

const Z90 = [0, 0, Math.SQRT1_2, Math.SQRT1_2] as const;
type Store = ReturnType<typeof createModelStore>;

function board(store: Store, name: string, size: Vec3, position: Vec3, rotation = [0, 0, 0, 1]) {
  const id = `i-${name}`;
  store.dispatch(createPart, {
    kind: "board",
    name,
    shape: { length: size[0], width: size[1], thickness: size[2] },
    placement: { position, rotation, mirrored: false },
    ids: { def: `d-${name}`, inst: id },
  } as never);
  return id as InstId;
}

function hardware(store: Store, itemId: string, position: Vec3, rotation = [0, 0, 0, 1]) {
  const item = HARDWARE.find((h) => h.id === itemId);
  const size = item?.sizes[0];
  if (!item || !size) throw new Error(itemId);
  const [length, width, thickness] = hardwareDims(item, size, "in");
  const id = `i-${itemId}-${Object.keys(store.current().instances).length}`;
  const r = store.dispatch(createPart, {
    kind: "hardware",
    name: item.name,
    shape: { length, width, thickness, item: item.id, size: size.id },
    material: hardwareMaterial(item, store.current().settings.defaultMaterial),
    placement: { position, rotation, mirrored: false },
    ids: { def: `d-${id}`, inst: id },
  } as never);
  if (!r.ok) throw new Error(r.error);
  return id as InstId;
}

const volumeOf = (m: Model, id: InstId) => {
  const svc = new GeometryService(kernel, jointContributions);
  svc.init(m);
  const p = svc.partOf(id)?.part;
  expect(p?.errors).toEqual([]);
  return p?.volume ?? 0;
};

/** A 12 × 4 × 3/4 host lying flat; a 6 × 4 × 3/4 guest with its end on the host's W+ edge. */
function tee(type: JointTypeId) {
  const store = createModelStore(createEmptyModel({ units: "in" }));
  const host = board(store, "Host", [12, 4, 0.75], [0, 0, 0]);
  const guest = board(store, "Guest", [6, 4, 0.75], [8, 4, 0], [...Z90]);
  const c = jointContact(type, store.current(), host, guest);
  if (!c.ok) throw new Error(c.reason);
  const r = store.dispatch(addJoint, {
    type,
    host: { inst: host, face: c.contact.hostFace },
    guest: { inst: guest, face: c.contact.guestFace },
  });
  if (!r.ok) throw new Error(r.error);
  const m = store.current();
  const j = Object.values(m.joints)[0];
  if (!j) throw new Error();
  const st = jointState(m, j);
  expect(st.ok ? "ok" : st.reason).toBe("ok");
  return {
    m,
    host: 12 * 4 * 0.75 - volumeOf(m, host),
    guest: 6 * 4 * 0.75 - volumeOf(m, guest),
    rows: hardwareList(m),
  };
}

const fmt = (v: number) => String(Math.round(v * 1000) / 1000);

describe("generic hardware [HW-01]", () => {
  test("every catalog item builds as a valid solid inside its box", () => {
    for (const item of HARDWARE) {
      const store = createModelStore(createEmptyModel({ units: "in" }));
      const id = hardware(store, item.id, [0, 0, 0]);
      const m = store.current();
      const def = m.definitions[m.instances[id]?.defId ?? ""];
      const [l, w, t] =
        def?.kind === "hardware"
          ? [def.shape.length, def.shape.width, def.shape.thickness]
          : [0, 0, 0];
      const v = volumeOf(m, id);
      expect(v).toBeGreaterThan(0);
      expect(v).toBeLessThanOrEqual(l * w * t * 1.001);
    }
  });

  test("hardware stays out of the cut list and goes in the hardware list, by item and size", () => {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    board(store, "Door", [20, 15, 0.75], [0, 0, 0]);
    hardware(store, "bar-pull", [1, 1, 0.75]);
    hardware(store, "bar-pull", [5, 1, 0.75]);
    const hinge = hardware(store, "butt-hinge", [0, 3, 0]);
    const m = store.current();
    expect(cutList(m).map((r) => r.name)).toEqual(["Door"]);
    const rows = hardwareList(m);
    expect(rows.map((r) => [r.name, r.qty, hardwareSizeText(r, fmt), r.material])).toEqual([
      ["Bar pull", 2, "3 3/4″ (96 mm) centers", "Steel"],
      ["Butt hinge", 1, "1 1/2″ × 1 1/4″", "Brass"],
    ]);
    // Another size: its box changes with it.
    const def = m.instances[hinge]?.defId ?? "";
    expect(store.dispatch(setHardwareSize, { def, size: "3" }).ok).toBe(true);
    const after = store.current().definitions[def];
    expect(after?.kind === "hardware" && [after.shape.size, after.shape.length]).toEqual(["3", 3]);
    expect(hardwareSizeText(hardwareList(store.current())[1] as never, fmt)).toBe("3″ × 2″");
  });

  test("hardware may overlap the wood: no overlap is reported", () => {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    const door = board(store, "Door", [20, 15, 0.75], [0, 0, 0]);
    const screw = hardware(store, "wood-screw", [1, 1, 0]);
    expect(allowedPair(store.current(), door, screw)).toBe(true);
  });

  test("non-wood parts are listed too", () => {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    store.dispatch(createPart, {
      kind: "solid",
      name: "Tile 1",
      shape: { length: 6, width: 6, thickness: 0.25 },
      placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1], mirrored: false },
    } as never);
    const rows = hardwareList(store.current());
    expect(rows.map((r) => [r.name, r.qty, hardwareSizeText(r, fmt), r.material])).toEqual([
      ["Tile", 1, "6 × 6 × 0.25", "Ceramic tile"],
    ]);
  });
});

describe("hardware joints [HW-02, JOIN-14]", () => {
  test("pocket screws: two stepped pockets in the guest, pilots in the host; listed", () => {
    const r = tee("pocketScrew");
    expect(r.guest).toBeGreaterThan(0.05);
    expect(r.host).toBeGreaterThan(0.001);
    expect(r.host).toBeLessThan(0.05);
    expect(r.rows.map((x) => [x.name, x.qty, hardwareSizeText(x, fmt)])).toEqual([
      ["Pocket screw", 2, "1.25"],
    ]);
  });

  test("pocket holes come out of the guest's T− face, not its T+", () => {
    const r = tee("pocketScrew");
    const svc = new GeometryService(kernel, jointContributions);
    svc.init(r.m);
    const pos = svc.partOf("i-Guest" as InstId)?.part?.mesh.positions ?? new Float32Array();
    // Some of the pocket's surface lies below mid-thickness, away from the end.
    let lowInside = false;
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i] ?? 0;
      const z = pos[i + 2] ?? 0;
      if (x > 1 && x < 2 && z > 0.01 && z < 0.3) lowInside = true;
    }
    expect(lowInside).toBe(true);
  });

  test("knock-down: a bolt through the host, a cross dowel across the guest", () => {
    const r = tee("knockDown");
    const bolt = Math.PI * (0.125 + 0.005) ** 2 * 4; // through the host's 4″ depth
    expect(r.host).toBeGreaterThan(bolt * 0.98);
    expect(r.guest).toBeGreaterThan(Math.PI * 0.1875 ** 2 * 0.75 * 0.98);
    expect(r.rows.map((x) => x.name)).toEqual(["Connector bolt", "Cross dowel"]);
  });

  test("bed bolt: bolt, counterbore and a nut mortise", () => {
    const r = tee("bedBolt");
    expect(r.host).toBeGreaterThan(Math.PI * 0.5 ** 2 * 0.375 * 0.98);
    expect(r.guest).toBeGreaterThan(0.1);
    expect(r.rows.map((x) => [x.name, x.qty])).toEqual([["Bed bolt and nut", 1]]);
  });

  test("cam locks: cams bored in the guest's face, bolt holes in the host", () => {
    const r = tee("camLock");
    const cam = Math.PI * (0.59 / 2) ** 2 * 0.5;
    expect(r.guest).toBeGreaterThan(cam * 0.98);
    expect(r.host).toBeGreaterThan(0);
    const cams = r.rows.find((x) => x.name === "Cam lock");
    expect(cams?.qty).toBeGreaterThanOrEqual(1);
  });

  test("hardware joints are hardware, not joinery, and need an end on the host", () => {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    const a = board(store, "A", [12, 4, 0.75], [0, 0, 0]);
    const b = board(store, "B", [12, 4, 0.75], [0, 0, 0.75]); // face to face
    const c = jointContact("camLock", store.current(), a, b);
    expect(c.ok).toBe(true);
    if (c.ok) {
      const { JOINT_TYPES } = require("../../src/joints/registry.ts");
      expect(JOINT_TYPES.camLock.category).toBe("hardware");
      expect(JOINT_TYPES.camLock.validPlacement(c.contact, store.current()).ok).toBe(false);
    }
  });
});

describe("drawer slide clearance [HW-04]", () => {
  /** A case side and a drawer side with a side-mount slide between, `gap` apart. */
  function drawer(gap: number) {
    const store = createModelStore(createEmptyModel({ units: "in" }));
    board(store, "Case side", [16, 6, 0.75], [0, 0, 0], [0.5, 0.5, 0.5, 0.5]);
    // Rotated so its T runs along X: x ∈ [0, 0.75].
    const at = 0.75 + gap;
    board(store, "Drawer side", [14, 4, 0.5], [at, 0, 1], [0.5, 0.5, 0.5, 0.5]);
    // The slide: L along Y, W along X, T along Z.
    const slide = hardware(store, "side-slide", [0.75 + 0.5, 0, 2], [...Z90]);
    return { m: store.current(), slide };
  }

  test("a 1/2″ gap suits a side-mount slide; 3/4″ doesn't", () => {
    const ok = slideGaps(drawer(0.5).m)[0];
    expect(ok?.gap).toBeCloseTo(0.5, 9);
    expect(ok?.required).toBeCloseTo(0.5, 9);
    const wide = slideGaps(drawer(0.75).m)[0];
    expect(wide?.gap).toBeCloseTo(0.75, 9);
  });
});
