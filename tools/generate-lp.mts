import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { locales, sourcePath } from "../lp/locales.ts";
import { renderLanding } from "../lp/render.ts";

for (const lang of locales) {
  const file = sourcePath(lang);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, renderLanding(lang));
}
console.log("Generated " + locales.length + " localized LP pages.");
