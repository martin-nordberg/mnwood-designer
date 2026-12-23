/** Write tests/fixtures/bench-500.mnwd (design §18). Run: bun scripts/make-bench.ts */
import { generateBench } from "../src/spike/bench/model.ts";

const path = new URL("../tests/fixtures/bench-500.mnwd", import.meta.url);
const json = `${JSON.stringify(generateBench(), null, 2)}\n`;
await Bun.write(path, json);
console.log(`Wrote ${path.pathname} (${(json.length / 1024).toFixed(0)} KB)`);
