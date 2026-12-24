/**
 * The Joint tool [JOIN-01]: with a type chosen (toolbar), click the host, then the guest. The two
 * must touch face to face at a place the type allows; the reason is shown when they don't. The
 * new joint is selected so its parameters show in the properties.
 */

import { createSignal } from "solid-js";
import { addJoint } from "../commands/jointCommands.ts";
import { jointContact } from "../joints/overlap.ts";
import { JOINT_TYPES } from "../joints/registry.ts";
import type { InstId } from "../model/types.ts";
import type { Tool, ToolContext, ToolPointer } from "./tool.ts";

export function jointTool(ctx: ToolContext): Tool {
  const { store, ui, selection } = ctx.session;
  const [host, setHost] = createSignal<InstId | undefined>(undefined, { ownedWrite: true });
  const [problem, setProblem] = createSignal<string | undefined>(undefined, { ownedWrite: true });

  const partAt = (p: ToolPointer): InstId | undefined => {
    const h = p.hit();
    if (!h) return undefined;
    const inst = store.current().instances[h.instId];
    return inst && !inst.locked ? inst.id : undefined;
  };

  return {
    id: "joint",
    cursor: () => "pointer",
    prompt: () => {
      const t = JOINT_TYPES[ui.jointType()];
      const name = (id: InstId) => store.model().instances[id]?.name ?? "part";
      const h = host();
      const base = h
        ? `${t.label}: click ${t.roles.guest}, touching ${name(h)}; Esc starts over`
        : `${t.label}: click ${t.roles.host}; Esc leaves`;
      return problem() ? `${problem()} — ${base}` : base;
    },
    onHover(p) {
      const id = partAt(p);
      ui.setHover(id ? { kind: "inst", id } : undefined);
    },
    onUp(p, click) {
      if (!click) return;
      const id = partAt(p);
      if (!id) return;
      const h = host();
      if (!h || h === id) {
        setHost(id);
        setProblem(undefined);
        selection.set([{ kind: "inst", id }]);
        return;
      }
      const m = store.current();
      const type = ui.jointType();
      const found = jointContact(type, m, h, id);
      if (!found.ok) return void setProblem(found.reason);
      const check = JOINT_TYPES[type].validPlacement(found.contact, m);
      if (!check.ok) return void setProblem(check.reason);
      const r = store.dispatch(addJoint, {
        type,
        host: { inst: h, face: found.contact.hostFace },
        guest: { inst: id, face: found.contact.guestFace },
      });
      if (!r.ok) return void setProblem(r.error);
      setProblem(undefined);
      setHost(undefined);
      const created = Object.values(store.current().joints).find(
        (j) => j.host.inst === h && j.guest.inst === id && j.host.face === found.contact.hostFace,
      );
      if (created) selection.set([{ kind: "joint", id: created.id }]);
    },
    onKey(e) {
      if (e.key === "Escape" && host()) {
        setHost(undefined);
        setProblem(undefined);
        return true;
      }
      return false;
    },
    onCancel: () => ui.setHover(undefined),
    dispose: () => {
      setHost(undefined);
      setProblem(undefined);
    },
  };
}
