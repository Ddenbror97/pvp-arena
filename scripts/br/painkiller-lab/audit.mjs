/** node scripts/br/painkiller-lab/audit.mjs [out.json] — the measurements the animation is built on. */
import fs from "node:fs";
import { openLab } from "./serve.mjs";
const lab = await openLab("scripts/br/painkiller-lab/audit-entry.ts");
const result = await lab.page.evaluate(() => window.audit());
fs.writeFileSync(process.argv[2] ?? "/tmp/pk-audit.json", JSON.stringify(result, null, 1));
await lab.close();
