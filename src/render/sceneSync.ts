/**
 * Scene synchronization (design §10.2): one Mesh with its edge LineSegments per instance, keyed by
 * instance ID. Placement → world matrix (mirrored copies flip winding by the negative
 * determinant); evaluation key → shared geometry; material, visibility and isolation → material
 * and flags. A reshaped part shows its blank box until the worker returns the exact geometry.
 * Before each viewport is drawn, its section plane is set as the parts' clip plane [VIEW-09].
 */

import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  DataTexture,
  EdgesGeometry,
  GreaterDepth,
  LessEqualDepth,
  LinearFilter,
  LinearMipmapLinearFilter,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  type Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Plane,
  RepeatWrapping,
} from "three";
import { materialInfo } from "../data/index.ts";
import type { GeometryClient } from "../geometry/client.ts";
import { displayColor } from "../model/paint.ts";
import { bodySize, worldMatrix } from "../model/transforms.ts";
import type { InstId, Model, PartDefinition, Units, Vec3 } from "../model/types.ts";
import {
  buildPartGeometry,
  disposePartGeometry,
  type PartGeometry,
  shadeGeometry,
} from "./partGeometry.ts";
import type { Renderer, Viewport } from "./renderer.ts";
import { KEEP_ALL, keptPlane, removedPlane } from "./section.ts";
import { FIGURE_MEAN, figureFor, figureKey, figurePixels } from "./woodFigure.ts";
import { type SurfaceMode, TILE } from "./woodUv.ts";

export interface SceneOptions {
  isolated?: ReadonlySet<InstId>;
  highlightJoints: boolean;
  /** Faces at 15%, hidden edges dashed [VIEW-07]. */
  xray?: boolean;
  /** Wood grain textures instead of flat colors [MAT-05]. */
  textures?: boolean;
  /** Hidden-line display: plain opaque faces, dark edges, hidden edges dashed [VIEW-07]. */
  hiddenLine?: boolean;
  /** Render-only offsets of the exploded view [VIEW-06]. */
  explode?: ReadonlyMap<InstId, Vec3>;
}

/** How a material's surfaces are textured: wood grain, plywood (plies on the edges) or flat. */
export function surfaceMode(def: PartDefinition): SurfaceMode {
  const info = materialInfo(def.material);
  if (info.kind === "sheet" && info.plies) return "sheet";
  return info.hasGrain ? "wood" : "none";
}

/**
 * Texture mode's shader: the map is an atlas of three cells (long grain, end grain, ply edge)
 * picked by the per-vertex surface; each cell tiles by fract(), with the unwrapped UV's
 * derivatives so mipmapping doesn't seam at tile edges.
 */
function patchAtlas(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      "#include <common>\nattribute float surface;\nvarying float vSurface;",
    )
    .replace("#include <uv_vertex>", "#include <uv_vertex>\nvSurface = surface;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying float vSurface;")
    .replace(
      "#include <map_fragment>",
      `#ifdef USE_MAP
  vec2 cellUv = vec2(fract(vMapUv.x), (fract(vMapUv.y) + floor(vSurface + 0.5)) / 3.0);
  vec2 cellScale = vec2(1.0, 1.0 / 3.0);
  diffuseColor *= textureGrad(map, cellUv, dFdx(vMapUv) * cellScale, dFdy(vMapUv) * cellScale);
#endif`,
    );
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
  /** The cut-away side's edges, in a view whose section shows it [VIEW-09]. */
  ghost?: LineSegments;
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
/** Hidden-line display: faces in paper white, like a drawing [VIEW-07]. */
export const PAPER_COLOR = new Color("#f3f1ea");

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
  private readonly cache = new Map<string, PartGeometry & { evalKey: string }>();
  /** Figure atlases by figure key [MAT-05]; generated on first use. */
  private readonly figures = new Map<string, DataTexture>();
  private textures = false;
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
  /** Hidden-line display's dashes: dark on the white faces. */
  private readonly hiddenLineDashMaterial = new LineDashedMaterial({
    color: new Color("#4a5566"),
    dashSize: 0.12,
    gapSize: 0.08,
    depthFunc: GreaterDepth,
    depthWrite: false,
  });
  private readonly selectedEdgeMaterial = new LineBasicMaterial({ color: SELECTED_EDGE });
  private readonly siblingEdgeMaterial = new LineBasicMaterial({ color: SIBLING_EDGE });
  private highlightJoints = false;
  private xray = false;
  private hiddenLine = false;
  private highlight: HighlightState = { selected: new Set(), siblings: new Set() };
  /**
   * The clip plane every part and edge material shares, set per viewport: its section's kept
   * side, or a plane that keeps everything (so the shaders don't change between views).
   */
  private readonly clip: Plane[] = [KEEP_ALL.clone()];
  /** The cut-away side, for the ghost edges. */
  private readonly ghostClip: Plane[] = [KEEP_ALL.clone()];
  private readonly ghostMaterial = new LineDashedMaterial({
    color: new Color("#8fa6c4"),
    transparent: true,
    opacity: 0.45,
    dashSize: 0.12,
    gapSize: 0.08,
    depthWrite: false,
  });
  /** Unclipped twins of the shared edge materials, for parts a scoped section leaves whole. */
  private readonly twins = new Map<Material, Material>();
  private readonly originals = new Map<Material, Material>();
  /** The last pass changed parts one by one (a scope or the ghost), so the next must undo it. */
  private perPart = false;
  private readonly offViewport: () => void;

  constructor(
    private readonly renderer: Renderer,
    private readonly client: GeometryClient,
  ) {
    this.ghostMaterial.clippingPlanes = this.ghostClip;
    for (const m of this.lineMaterials()) m.clippingPlanes = this.clip;
    this.offViewport = renderer.onViewport((vp) => this.enterViewport(vp));
  }

  private lineMaterials(): Material[] {
    return [
      this.edgeMaterial,
      this.xrayEdgeMaterial,
      this.hiddenEdgeMaterial,
      this.hiddenLineDashMaterial,
      this.selectedEdgeMaterial,
      this.siblingEdgeMaterial,
    ];
  }

  /**
   * Set up a viewport's pass [VIEW-09]: its section's plane for every clipped material; with a
   * scope, parts outside it drawn whole; with the ghost on, the cut-away edges drawn faintly.
   */
  private enterViewport(vp: Viewport): void {
    const s = vp.section?.on ? vp.section : undefined;
    const plane = this.clip[0];
    const ghostPlane = this.ghostClip[0];
    if (!plane || !ghostPlane) return;
    if (s) {
      keptPlane(s, plane);
      removedPlane(s, ghostPlane);
    } else plane.copy(KEEP_ALL);
    const perPart = !!s && (s.scope !== undefined || s.ghost);
    if (!perPart && !this.perPart) return;
    this.perPart = perPart;
    const scope = s?.scope ? new Set(s.scope) : undefined;
    for (const obj of this.objects.values()) {
      const cut = !s || !scope || scope.has(obj.instId);
      obj.material.clippingPlanes = cut ? this.clip : null;
      this.clipLines(obj.edges, cut);
      if (obj.hidden) this.clipLines(obj.hidden, cut);
      const ghost = !!s?.ghost && (!scope || scope.has(obj.instId));
      if (ghost && !obj.ghost) {
        obj.ghost = new LineSegments(obj.edges.geometry, this.ghostMaterial);
        obj.ghost.matrixAutoUpdate = false;
        obj.ghost.renderOrder = 3;
        obj.mesh.add(obj.ghost);
      }
      if (obj.ghost) {
        if (ghost && obj.ghost.geometry !== obj.edges.geometry)
          obj.ghost.geometry = obj.edges.geometry;
        if (ghost) withLineDistances(obj.ghost);
        obj.ghost.visible = ghost;
      }
    }
  }

  /** Clipped edges use the shared materials; whole ones their unclipped twins. */
  private clipLines(lines: LineSegments, clipped: boolean): void {
    const current = lines.material as Material;
    const original = this.originals.get(current) ?? current;
    if (clipped) {
      lines.material = original;
      return;
    }
    let twin = this.twins.get(original);
    if (!twin) {
      twin = original.clone();
      twin.clippingPlanes = null;
      this.twins.set(original, twin);
      this.originals.set(twin, original);
    }
    lines.material = twin;
  }

  dispose(): void {
    this.offViewport();
    for (const m of this.twins.values()) m.dispose();
    this.ghostMaterial.dispose();
    for (const id of [...this.objects.keys()]) this.remove(id);
    for (const g of this.cache.values()) disposePartGeometry(g);
    this.cache.clear();
    for (const t of this.figures.values()) t.dispose();
    this.figures.clear();
    this.edgeMaterial.dispose();
    this.xrayEdgeMaterial.dispose();
    this.hiddenLineDashMaterial.dispose();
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
    const dashed = [this.hiddenEdgeMaterial, this.hiddenLineDashMaterial, this.ghostMaterial];
    for (const m of [...dashed, ...dashed.flatMap((d) => this.twins.get(d) ?? [])])
      if (m instanceof LineDashedMaterial) {
        m.dashSize = 6 * unitsPerPx;
        m.gapSize = 4 * unitsPerPx;
      }
  }

  /** Bring the scene in line with the model and the evaluated geometry. */
  sync(model: Model, options: SceneOptions): void {
    if (options.highlightJoints !== this.highlightJoints) {
      this.highlightJoints = options.highlightJoints;
      this.reshadeAll();
    }
    this.xray = options.xray ?? false;
    this.hiddenLine = !this.xray && (options.hiddenLine ?? false);
    this.textures = options.textures ?? false;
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
      const mode = surfaceMode(def);
      const key = g ? `${g.key}|${def.grain}|${mode}|${model.settings.units}` : "";
      if (part && g && obj.geometryKey !== key) {
        this.useEvaluated(obj, key, g.key, part, def, mode, model.settings.units);
        obj.shownShape = def.shape;
        obj.shownShaping = def.shaping;
      } else if (!part || obj.shownShape !== def.shape || obj.shownShaping !== def.shaping) {
        this.useBlank(obj, def);
      }
      obj.mesh.matrix.copy(worldMatrix(model, inst.id));
      const off = options.explode?.get(inst.id);
      if (off) obj.mesh.matrix.premultiply(new Matrix4().makeTranslation(off[0], off[1], off[2]));
      if (obj.geometryKey.startsWith("blank:")) {
        const [l, w, t] = bodySize(def);
        obj.mesh.matrix.multiply(new Matrix4().makeScale(l, w, t));
      }
      obj.mesh.matrixWorldNeedsUpdate = true;
      const info = materialInfo(def.material);
      const map =
        this.textures && !this.hiddenLine && def.finish.kind !== "paint"
          ? this.figureFor(def)
          : null;
      if (obj.material.map !== map) {
        obj.material.map = map;
        obj.material.needsUpdate = true;
      }
      obj.material.color.set(displayColor(model, def));
      // The figure averages a little under white; raise the color to keep the same tone.
      if (map) obj.material.color.multiplyScalar(1 / FIGURE_MEAN);
      // Hidden-line display: no shading by grain or joints, just paper and lines.
      const vertexColors = !this.hiddenLine && obj.tags !== undefined;
      if (obj.material.vertexColors !== vertexColors) {
        obj.material.vertexColors = vertexColors;
        obj.material.needsUpdate = true;
      }
      if (this.hiddenLine) obj.material.color.copy(PAPER_COLOR);
      this.applyOpacity(
        obj,
        this.xray
          ? XRAY_OPACITY
          : this.hiddenLine
            ? 1
            : effectiveOpacity(model, inst.id) * info.opacity,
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
    if (this.xray || this.hiddenLine) {
      if (!obj.hidden) {
        obj.hidden = new LineSegments(obj.edges.geometry, this.hiddenEdgeMaterial);
        obj.hidden.matrixAutoUpdate = false;
        obj.hidden.renderOrder = 3;
        obj.mesh.add(obj.hidden);
      }
      if (obj.hidden.geometry !== obj.edges.geometry) obj.hidden.geometry = obj.edges.geometry;
      obj.hidden.material = this.xray ? this.hiddenEdgeMaterial : this.hiddenLineDashMaterial;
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
    material.clippingPlanes = this.clip;
    material.onBeforeCompile = patchAtlas;
    material.customProgramCacheKey = () => "wood-atlas";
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

  /** The figure atlas for a part's material, or null for materials drawn flat. */
  private figureFor(def: PartDefinition): DataTexture | null {
    const f = figureFor(def.material, materialInfo(def.material).hasGrain);
    if (!f) return null;
    const key = figureKey(f);
    let t = this.figures.get(key);
    if (!t) {
      const size = 512;
      t = new DataTexture(figurePixels(f, size, TILE.pliesPerTile), size, size * 3);
      t.wrapS = RepeatWrapping;
      t.magFilter = LinearFilter;
      t.minFilter = LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 4;
      t.needsUpdate = true;
      this.figures.set(key, t);
    }
    return t;
  }

  private useEvaluated(
    obj: PartObject,
    key: string,
    evalKey: string,
    part: NonNullable<ReturnType<GeometryClient["part"]>>,
    def: PartDefinition,
    mode: SurfaceMode,
    units: Units,
  ): void {
    if (obj.geometryKey === key) return;
    let g = this.cache.get(key);
    if (!g) {
      g = {
        ...buildPartGeometry(part, def.grain, this.highlightJoints, { mode, units }),
        evalKey,
      };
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
    for (const g of this.cache.values()) {
      const part = this.client.part(g.evalKey);
      if (part) shadeGeometry(g.geometry, part, g.tags, g.grain, this.highlightJoints);
    }
  }
}

/** Dashed lines need per-vertex distances; computed once per shared geometry. */
function withLineDistances(lines: LineSegments): void {
  const g = lines.geometry as BufferGeometry;
  if (!g.getAttribute("lineDistance")) lines.computeLineDistances();
}
