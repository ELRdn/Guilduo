/**
 * Record an editorial review, never called by a build or workflow. The default
 * command reports differences without updating receipts.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { checkSources, locales, verifyImages } from "../public-docs/catalog.ts";

const file = new URL("../public-docs/reviews.json", import.meta.url);
const { content, expected } = checkSources();
const previous = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) as typeof expected;
const pending = Object.keys(expected).filter((key) =>
  locales.some((l) => expected[key][l] !== previous[key]?.[l]),
);
const [action, ...ids] = process.argv.slice(2);
if (!action) {
  for (const key of pending)
    console.log(key, locales.filter((l) => expected[key][l] !== previous[key]?.[l]).join(", "));
  console.log(
    `${pending.length} reviews pending.${pending.length ? " All translations of an article must be checked together." : ""}`,
  );
  if (pending.length) process.exitCode = 1;
} else {
  if (action !== "--reviewed" || !ids.length || ids.some((id) => !Object.hasOwn(expected, id)))
    throw new Error("Use --reviewed followed by the reviewed article IDs or _ui.");
  verifyImages(content);
  const approved = new Set(ids);
  const next = Object.fromEntries(
    Object.entries(expected).map(([id, fields]) => [id, approved.has(id) ? fields : previous[id]]),
  );
  writeFileSync(file, JSON.stringify(next, null, 2) + "\n");
  console.log(`Recorded ${approved.size} reviews across ${locales.length} languages.`);
}
