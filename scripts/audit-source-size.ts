import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const roots = ["packages", "runtime", "tests"];
const extensions = new Set([".ts", ".c", ".h"]);
const records: { path: string; lines: number }[] = [];

async function visit(path: string): Promise<void> {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (entry.name === "dist" || entry.name === "node_modules") continue;
    const child = join(path, entry.name);
    if (entry.isDirectory()) await visit(child);
    else if (
      [...extensions].some((extension) => entry.name.endsWith(extension))
    ) {
      const source = await readFile(child, "utf8");
      records.push({ path: child, lines: source.split(/\r?\n/u).length });
    }
  }
}

for (const root of roots) await visit(root);
records.sort(
  (left, right) =>
    right.lines - left.lines || left.path.localeCompare(right.path),
);
for (const record of records.slice(0, 30))
  console.log(`${String(record.lines).padStart(4)} ${record.path}`);

const warnings = records.filter(
  (record) => record.lines > 500 && record.lines <= 700,
);
for (const warning of warnings)
  console.warn(
    `WARN: cohesive source module exceeds preferred 500 lines: ${warning.path} (${warning.lines})`,
  );
const failures = records.filter((record) => record.lines > 700);
if (failures.length > 0) {
  for (const failure of failures)
    console.error(
      `FAIL: source module exceeds 700 lines: ${failure.path} (${failure.lines})`,
    );
  process.exitCode = 1;
}
