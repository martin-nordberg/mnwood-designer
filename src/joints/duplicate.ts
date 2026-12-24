/**
 * Joint duplication [DUP-08]: after parts are copied, each joint on a source is offered for the
 * copies when the copied pair (or a copy and the source's untouched partner) still touches in a
 * place the joint's type allows. Copied joints share the original's family, so editing one copy's
 * parameters edits them all.
 */

import type { AddJointArgs } from "../commands/jointCommands.ts";
import type { InstId, Model } from "../model/types.ts";
import { jointContact } from "./overlap.ts";
import { JOINT_TYPES } from "./registry.ts";

export function jointsToCopy(
  after: Model,
  copies: Readonly<Record<InstId, InstId>>,
): AddJointArgs[] {
  const out: AddJointArgs[] = [];
  const key = (a: AddJointArgs) => [a.host.inst, a.host.face, a.guest.inst].join("|");
  const existing = new Set(
    Object.values(after.joints).map((j) => [j.host.inst, j.host.face, j.guest.inst].join("|")),
  );
  for (const j of Object.values(after.joints)) {
    const host = copies[j.host.inst] ?? j.host.inst;
    const guest = copies[j.guest.inst] ?? j.guest.inst;
    if (host === j.host.inst && guest === j.guest.inst) continue;
    if (!after.instances[host] || !after.instances[guest]) continue;
    const c = jointContact(j.type, after, host, guest);
    if (!c.ok || !JOINT_TYPES[j.type].validPlacement(c.contact, after).ok) continue;
    const args: AddJointArgs = {
      type: j.type,
      family: j.familyId,
      host: { inst: host, face: c.contact.hostFace },
      guest: { inst: guest, face: c.contact.guestFace },
    };
    if (existing.has(key(args))) continue;
    existing.add(key(args));
    out.push(args);
  }
  return out;
}
