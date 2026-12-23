/** After copying parts, offer to copy their joints too, in a confirm dialog [DUP-08]. */

import { addJoint } from "../commands/jointCommands.ts";
import { jointsToCopy } from "../joints/duplicate.ts";
import { JOINT_TYPES } from "../joints/registry.ts";
import type { InstId } from "../model/types.ts";
import type { Session } from "./session.ts";

export async function offerJointCopies(
  session: Session,
  copies: Record<InstId, InstId>,
): Promise<number> {
  const { store, dialogs, ui } = session;
  const candidates = jointsToCopy(store.current(), copies);
  if (!candidates.length) return 0;
  const m = store.current();
  const lines = candidates
    .slice(0, 6)
    .map(
      (c) =>
        `${JOINT_TYPES[c.type].label}: ${m.instances[c.guest.inst]?.name} to ${m.instances[c.host.inst]?.name}`,
    );
  if (candidates.length > 6) lines.push(`…and ${candidates.length - 6} more`);
  const answer = await dialogs.ask({
    title:
      candidates.length === 1 ? "Copy the joint too?" : `Copy ${candidates.length} joints too?`,
    message: `The copies touch where the originals are joined.\n${lines.join("\n")}`,
    buttons: [
      {
        label: candidates.length === 1 ? "Copy joint" : "Copy joints",
        value: "copy",
        primary: true,
      },
      { label: "Not now", value: "skip" },
    ],
    dismissValue: "skip",
  });
  if (answer !== "copy") return 0;
  const r = store.group(
    candidates.length === 1 ? "Copy joint" : `Copy ${candidates.length} joints`,
    (dispatch) => candidates.every((c) => dispatch(addJoint, c).ok),
  );
  if (!r.ok) ui.notify(r.error, "error");
  return r.ok ? candidates.length : 0;
}
