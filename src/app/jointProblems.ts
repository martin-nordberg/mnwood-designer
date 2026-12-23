/** Invalid joints [JOIN-06]: kept in the model and listed in the problems drawer with the reason. */

import { createMemo } from "solid-js";
import { JOINT_TYPES } from "../joints/registry.ts";
import { jointState } from "../joints/state.ts";
import type { Problem } from "./problems.ts";
import type { Session } from "./session.ts";

export function registerJointProblems(session: Session): () => void {
  const problems = createMemo(() => {
    const m = session.store.model();
    const out: Problem[] = [];
    for (const j of Object.values(m.joints)) {
      const st = jointState(m, j);
      if (st.ok) continue;
      const host = m.instances[j.host.inst]?.name ?? "part";
      const guest = m.instances[j.guest.inst]?.name ?? "part";
      out.push({
        id: `joint:${j.id}`,
        kind: "joint",
        severity: "error",
        message: `${JOINT_TYPES[j.type].label} joining ${guest} to ${host}: ${st.reason}`,
        items: [{ kind: "joint", id: j.id }],
      });
    }
    return out;
  });
  return session.problems.register("joint", problems);
}
