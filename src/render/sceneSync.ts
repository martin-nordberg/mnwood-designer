/**
 * Scene synchronization (design §10.2): one Mesh with its edge LineSegments per instance, keyed by
 * instance ID. Placement → world matrix (mirrored copies flip winding by the negative
 * determinant); evaluation key → shared geometry; material, visibility and isolation → material
 * and flags. A reshaped part shows its blank box until the worker returns the exact geometry.
 */

import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  EdgesGeometry,
  GreaterDepth,
  LessEqualDepth,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
} from "three";
import { materialInfo } from "../data/index.ts";
import type { GeometryClient } from "../geometry/client.ts";
import { displayColor } from "../model/paint.ts";
import { bodySize, worldMatrix } from "../model/transforms.ts";
import type { InstId, Model, PartDefinition } from "../model/types.ts";
import {
  buildPartGeometry,
  disposePartGeometry,
  type PartGeometry,
  shadeGeometry,
} from "./partGeometry.ts";
import type { Renderer } from "./renderer.ts";

export interface SceneOptions {
  isolated?: ReadonlySet<InstId>;
  highlightJoints: boolean;
  /** Faces at 15%, hidden edges dashed [VIEW-07]. */
  xray?: boolean;
}

/** Face opacity in X-ray mode (design §10.5). */
export const XRAY_OPACITY = 0.15;

/** The part's override, or else the model's opacity [VIEW-05]. */
export function effectiveOpacity(model: Model, instId: InstId): number {
  const o = model.instances[instId]?.opacity ?? model.settings.opacity;
  return Math.min(1, Math.max(0.05, o));
}

export interface PartObject {
  instId: InstId;
  mesh: Mesh;
  edges: LineSegments;
  /** Hidden-line edges, drawn in X-ray mode. */
  hidden?: LineSegments;
  material: MeshStandardMaterial;
  /** Geometry cache key in use, or "blank:…" for the stand-in box. */
  geometryKey: string;
  /** The shape the shown geometry was evaluated for. */
  shownShape: unknown;
  shownShaping: unknown;
  /** Per-triangle tags of the shown geometry; undefined for the blank. */
  tags?: Uint16Array;
}

export const EDGE_COLOR = new Color("#121a26");
const BLACK = new Color(0, 0, 0);
/** In X-ray the faces are faint, so visible edges are light against the background. */
export const XRAY_EDGE_COLOR = new Color("#e4ebf5");

/** A unit box at the local origin, scaled to the body size for the stand-in. */
const UNIT_BOX = new BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0.5);
const UNIT_BOX_EDGES = new EdgesGeometry(UNIT_BOX);

export interface HighlightState {
  selected: ReadonlySet<InstId>;
  hovered?: InstId;
  /** Linked copies of a selected part [DUP-10]. */
  siblings: ReadonlySet<InstId>;
}

const SELECTED_EMISSIVE = new Color("#1d4f80");
const HOVER_EMISSIVE = new Color("#24405f");
const SELECTED_EDGE = new Color("#8fc3f5");
const SIBLING_EDGE = new Color("#5d86b0");

export class SceneSync {
  readonly objects = new Map<InstId, PartObject>();
  private readonly cache = new Map<string, PartGeometry>();
  private readonly edgeMaterial = new LineBasicMaterial({ color: EDGE_COLOR });
  /** X-ray: visible edges after the faces, then hidden edges where something is in front. */
  private readonly xrayEdgeMaterial = new LineBasicMaterial({
    color: XRAY_EDGE_COLOR,
    transparent: true,
    opacity: 1,
    depthFunc: LessEqualDepth,
  });
  private readonly hiddenEdgeMaterial = new LineDashedMaterial({
    color: new Color("#8fa6c4"),
    transparent: true,
    opacity: 0.55,
    dashSize: 0.12,
    gapSize: 0.08,
    depthFunc: GreaterDepth,
    depthWrite: false,
  });
  private readonly selectedEdgeMaterial = new LineBasicMaterial({ color: SELECTED_EDGE });
  private readonly siblingEdgeMaterial = new LineBasicMaterial({ color: SIBLING_EDGE });
  private highlightJoints = false;
  private xray = false;
  private highlight: HighlightState = { selected: new Set(), siblings: new Set() };

  constructor(
    private readonly renderer: Renderer,
    private readonly client: GeometryClient,
  ) {}

  dispose(): void {
    for (const id of [...this.objects.keys()]) this.remove(id);
    for (const g of this.cache.values()) disposePartGeometry(g);
    this.cache.clear();
    this.edgeMaterial.dispose();
    this.xrayEdgeMaterial.dispose();
    this.hiddenEdgeMaterial.dispose();
    this.selectedEdgeMaterial.dispose();
    this.siblingEdgeMaterial.dispose();
  }

  /** Show the selection, hover and linked siblings [SEL-10, DUP-10]. */
  setHighlight(state: HighlightState): void {
    this.highlight = state;
    for (const obj of this.objects.values()) this.applyHighlight(obj);
    this.renderer.requestRender();
  }

  private applyHighlight(obj: PartObject): void {
    const { selected, hovered, siblings } = this.highlight;
    const isSelected = selected.has(obj.instId);
    obj.material.emissive.copy(
      isSelected ? SELECTED_EMISSIVE : hovered === obj.instId ? HOVER_EMISSIVE : BLACK,
    );
    obj.edges.material = isSelected
      ? this.selectedEdgeMaterial
      : siblings.has(obj.instId)
        ? this.siblingEdgeMaterial
        : this.xray
          ? this.xrayEdgeMaterial
          : this.edgeMaterial;
  }

  /** Dash size in model units: about 6 px on screen at the given scale. */
  setDashScale(unitsPerPx: number): void {
    this.hiddenEdgeMaterial.dashSize = 6 * unitsPerPx;
    this.hiddenEdgeMaterial.gapSize = 4 * unitsPerPx;
  }

  /** Bring the scene in line with the model and the evaluated geometry. */
  sync(model: Model, options: SceneOptions): void {
    if (options.highlightJoints !== this.highlightJoints) {
      this.highlightJoints = options.highlightJoints;
      this.reshadeAll();
    }
    this.xray = options.xray ?? false;
    const geo = this.client.instances();
    for (const id of this.objects.keys()) if (!model.instances[id]) this.remove(id);
    for (const inst of Object.values(model.instances)) {
      const def = model.definitions[inst.defId];
      if (!def) continue;
      const obj = this.objects.get(inst.id) ?? this.add(inst.id);
      // Geometry: new evaluated geometry as soon as it arrives; while a reshaped part waits for
      // its new geometry, the blank box stands in (§7.4).
      const g = geo.get(inst.id);
      const part = g ? this.client.part(g.key) : undefined;
      const key = g ? `${g.key}|${def.grain}` : "";
      if (part && obj.geometryKey !== key) {
        this.useEvaluated(obj, key, part, def);
        obj.shownShape = def.shape;
        obj.shownShaping = def.shaping;
      } else if (!part || obj.shownShape !== def.shape || obj.shownShaping !== def.shaping) {
        this.useBlank(obj, def);
      }
      obj.mesh.matrix.copy(worldMatrix(model, inst.id));
      if (obj.geometryKey.startsWith("blank:")) {
        const [l, w, t] = bodySize(def);
        obj.mesh.matrix.multiply(new Matrix4().makeScale(l, w, t));
      }
      obj.mesh.matrixWorldNeedsUpdate = true;
      const info = materialInfo(def.material);
      obj.material.color.set(displayColor(model, def));
      this.applyOpacity(
        obj,
        this.xray ? XRAY_OPACITY : effectiveOpacity(model, inst.id) * info.opacity,
      );
      obj.mesh.visible = inst.visible && (!options.isolated || options.isolated.has(inst.id));
      obj.mesh.userData = { instId: inst.id };
    }
    this.collect();
    this.renderer.requestRender();
  }

  private applyOpacity(obj: PartObject, opacity: number): void {
    const transparent = opacity < 0.999;
    const m = obj.material;
    if (m.transparent !== transparent) m.needsUpdate = true;
    m.transparent = transparent;
    m.opacity = opacity;
    // Transparent parts draw in the sorted second pass without depth writes; in X-ray the faces
    // still write depth, so hidden edges can be found by the greater-depth test.
    m.depthWrite = !transparent || this.xray;
    obj.edges.material = this.xray ? this.xrayEdgeMaterial : this.edgeMaterial;
    obj.edges.renderOrder = this.xray ? 2 : 0;
    if (this.xray) {
      if (!obj.hidden) {
        obj.hidden = new LineSegments(obj.edges.geometry, this.hiddenEdgeMaterial);
        obj.hidden.matrixAutoUpdate = false;
        obj.hidden.renderOrder = 3;
        obj.mesh.add(obj.hidden);
      }
      if (obj.hidden.geometry !== obj.edges.geometry) obj.hidden.geometry = obj.edges.geometry;
      withLineDistances(obj.hidden);
      obj.hidden.visible = true;
    } else if (obj.hidden) obj.hidden.visible = false;
  }

  private add(instId: InstId): PartObject {
    const material = new MeshStandardMaterial({
      flatShading: true,
      roughness: 0.85,
      metalness: 0,
      vertexColors: true,
      // Keep faces just behind their own edge lines.
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    const mesh = new Mesh(UNIT_BOX, material);
    mesh.matrixAutoUpdate = false;
    const edges = new LineSegments(UNIT_BOX_EDGES, this.edgeMaterial);
    edges.matrixAutoUpdate = false;
    mesh.add(edges);
    this.renderer.world.add(mesh);
    const obj: PartObject = {
      instId,
      mesh,
      edges,
      material,
      geometryKey: "",
      shownShape: undefined,
      shownShaping: undefined,
    };
    this.objects.set(instId, obj);
    return obj;
  }

  private remove(instId: InstId): void {
    const obj = this.objects.get(instId);
    if (!obj) return;
    this.release(obj.geometryKey);
    this.renderer.world.remove(obj.mesh);
    obj.material.dispose();
    this.objects.delete(instId);
  }

  private useEvaluated(
    obj: PartObject,
    key: string,
    part: NonNullable<ReturnType<GeometryClient["part"]>>,
    def: PartDefinition,
  ): void {
    if (obj.geometryKey === key) return;
    let g = this.cache.get(key);
    if (!g) {
      g = buildPartGeometry(part, def.grain, this.highlightJoints);
      this.cache.set(key, g);
    }
    g.users++;
    this.release(obj.geometryKey);
    obj.geometryKey = key;
    obj.mesh.geometry = g.geometry;
    obj.edges.geometry = g.edges;
    obj.tags = g.tags;
    obj.material.vertexColors = true;
    obj.material.needsUpdate = true;
  }

  private useBlank(obj: PartObject, def: PartDefinition): void {
    const key = `blank:${def.id}`;
    if (obj.geometryKey === key) return;
    this.release(obj.geometryKey);
    obj.geometryKey = key;
    obj.mesh.geometry = UNIT_BOX;
    obj.edges.geometry = UNIT_BOX_EDGES;
    obj.tags = undefined;
    obj.material.vertexColors = false;
    obj.material.needsUpdate = true;
  }

  private release(key: string): void {
    const g = this.cache.get(key);
    if (g) g.users--;
  }

  /** Free geometry no instance uses, beyond a small reserve for undo. */
  private collect(): void {
    const unused = [...this.cache.entries()].filter(([, g]) => g.users <= 0);
    const reserve = 32;
    for (const [key, g] of unused.slice(0, Math.max(0, unused.length - reserve))) {
      disposePartGeometry(g);
      this.cache.delete(key);
    }
  }

  private reshadeAll(): void {
    for (const [key, g] of this.cache) {
      const evalKey = key.slice(0, key.lastIndexOf("|"));
      const grain = key.slice(key.lastIndexOf("|") + 1) as PartDefinition["grain"];
      const part = this.client.part(evalKey);
      if (part) shadeGeometry(g.geometry, part, g.tags, grain, this.highlightJoints);
    }
  }
}

/** Dashed lines need per-vertex distances; computed once per shared geometry. */
function withLineDistances(lines: LineSegments): void {
  const g = lines.geometry as BufferGeometry;
  if (!g.getAttribute("lineDistance")) lines.computeLineDistances();
}
