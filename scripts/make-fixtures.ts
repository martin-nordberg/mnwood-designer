/**
 * Write the Phase 3 golden fixtures (tests/fixtures/*.mnwd) from their builders: the cabinet
 * with raised-panel doors, the drop-front bread box and the hexagonal trivet.
 * Run: bun --conditions=browser scripts/make-fixtures.ts
 */

import { writeFileSync } from "node:fs";
import { wrapFile } from "../src/model/factory.ts";
import { encodeFile } from "../src/persistence/codec.ts";
import { buildBreadBox } from "../tests/fixtures/breadBox.ts";
import { buildCabinet } from "../tests/fixtures/cabinet.ts";
import { buildTrivet } from "../tests/fixtures/trivet.ts";

for (const [file, build] of [
  ["cabinet.mnwd", buildCabinet],
  ["bread-box.mnwd", buildBreadBox],
  ["trivet.mnwd", buildTrivet],
] as const) {
  const bytes = await encodeFile(wrapFile(build().current()), false);
  writeFileSync(new URL(`../tests/fixtures/${file}`, import.meta.url), bytes);
  console.log(`wrote tests/fixtures/${file} (${bytes.length} bytes)`);
}
