/**
 * The `?e2e` test hook (`window.__mnwd`), typed as far as the specs that import this file use
 * it. Older specs reach it through `any`.
 */

export interface E2EModel {
  instances: Record<string, { name: string; defId: string; visible: boolean }>;
  definitions: Record<string, { gluedUp?: { boards: number } }>;
  savedViews: Record<string, { name: string; explode: number }>;
  sheets: { views: { source: string }[] }[] | null;
}

export interface E2EHook {
  scene?: { objects: Map<string, unknown> };
  renderer: { viewState(): { views: { kind: string; q: number[] }[] } };
  session: {
    ui: { explode(): number; xray(): boolean };
    store: { current(): E2EModel; model(): E2EModel };
    problems: { all(): { kind: string; message: string }[] };
  };
}

declare global {
  interface Window {
    __mnwd?: E2EHook;
  }
}
