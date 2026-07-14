import { readFile, readdir } from "node:fs/promises";
import { basename, extname, join } from "node:path";
interface Record {
  path: string;
  lines: number;
  limit: number;
}
const records: Record[] = [];
function maximum(path: string): number | undefined {
  const extension = extname(path);
  if (extension === ".c") return 400;
  if (extension === ".h") return 350;
  if (extension !== ".ts") return undefined;
  if (path.startsWith("tests/")) return 400;
  if (basename(path) === "index.ts") return 100;
  if (["lowerer.ts", "emitter.ts"].includes(basename(path))) return 200;
  return 350;
}
async function visit(path: string): Promise<void> {
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (["dist", "node_modules", ".build"].includes(entry.name)) continue;
    const child = join(path, entry.name);
    if (entry.isDirectory()) await visit(child);
    else {
      const limit = maximum(child);
      if (limit === undefined) continue;
      records.push({
        path: child,
        lines: (await readFile(child, "utf8")).split(/\r?\n/u).length,
        limit,
      });
    }
  }
}
for (const root of ["packages", "runtime", "tests"]) await visit(root);
records.sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
for (const record of records.slice(0, 30))
  console.log(`${String(record.lines).padStart(4)} ${record.path}`);
const failures = records.filter(
  (record) => record.lines > record.limit || record.lines > 500,
);
for (const failure of failures)
  console.error(
    `FAIL ${failure.path}: ${failure.lines} lines (limit ${failure.limit})`,
  );
if (failures.length) process.exitCode = 1;
else console.log(`Source-size audit passed (${records.length} files).`);
