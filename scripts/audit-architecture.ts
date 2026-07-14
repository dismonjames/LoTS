import { access, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const failures: string[] = [];
async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
async function files(path: string): Promise<string[]> {
  if (!(await exists(path))) return [];
  const result: string[] = [];
  for (const entry of await readdir(path, { withFileTypes: true })) {
    if (["node_modules", ".git", ".build"].includes(entry.name)) continue;
    const child = join(path, entry.name);
    if (entry.isDirectory()) result.push(...(await files(child)));
    else result.push(child);
  }
  return result;
}

for (const root of ["packages", "runtime"]) {
  for (const path of await files(root)) {
    if (/\/dist\//u.test(path) || path.endsWith("tsconfig.tsbuildinfo"))
      failures.push(`source-local build artifact: ${path}`);
    if (path.endsWith(".js") && (await exists(path.replace(/\.js$/u, ".ts"))))
      failures.push(`generated JavaScript beside TypeScript: ${path}`);
  }
}
for (const entry of await readdir("packages", { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  if (await exists(join("packages", entry.name, "dist")))
    failures.push(`package dist directory: packages/${entry.name}/dist`);
}
if (await exists("runtime/core/dist"))
  failures.push("runtime dist directory: runtime/core/dist");

const boundaries: Array<[string, RegExp, string]> = [
  ["packages/frontend/src", /@lots\/backend-c/u, "frontend imports backend-c"],
  ["packages/backend-c/src", /@lots\/frontend/u, "backend-c imports frontend"],
  [
    "packages/module-resolver/src",
    /@lots\/backend-c/u,
    "module-resolver imports backend-c",
  ],
  [
    "packages/module-graph/src",
    /@lots\/backend-c/u,
    "module-graph imports backend-c",
  ],
  ["packages/loir/src", /from ["']typescript["']/u, "LoIR imports TypeScript"],
];
for (const [root, pattern, label] of boundaries) {
  for (const path of await files(root)) {
    if (!path.endsWith(".ts")) continue;
    if (pattern.test(await readFile(path, "utf8")))
      failures.push(`${label}: ${path}`);
  }
}
for (const root of ["packages", "tests"]) {
  for (const path of await files(root)) {
    if (!path.endsWith(".ts")) continue;
    const source = await readFile(path, "utf8");
    if (
      /from\s+["'][^"']*(?:packages\/[^/]+\/src|\.\.\/cli\/src|\.\.\/\.\.\/packages\/)/u.test(
        source,
      )
    )
      failures.push(`cross-package deep source import: ${path}`);
  }
}
if (await exists("packages/cli/src/compiler.ts"))
  failures.push("compiler orchestration must not live in the CLI package");
for (const path of await files(".")) {
  if (!/\.(?:ts|js|json|md)$/u.test(path)) continue;
  if (/node_modules/u.test(path)) continue;
  const source = await readFile(path, "utf8");
  if (/\bBun\.|\bbun (?:run|test|install)|bun\.lock/u.test(source))
    failures.push(`Bun usage: ${path}`);
}
for (const path of await files("packages")) {
  if (!path.endsWith("package.json")) continue;
  const data = JSON.parse(await readFile(path, "utf8")) as {
    dependencies?: Record<string, string>;
  };
  const name = path.split("/")[1];
  if (name && data.dependencies?.[`@lots/${name}`])
    failures.push(`self workspace dependency: ${path}`);
}
for (const failure of failures) console.error(`FAIL ${failure}`);
if (failures.length > 0) process.exitCode = 1;
else console.log("Architecture audit passed.");
