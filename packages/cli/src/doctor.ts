import { constants } from "node:fs";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { platform, arch, version as nodeVersion, cwd } from "node:process";
import ts from "typescript";
import { discoverCompiler, runProcess } from "@lots/backend-c";

interface Check {
  label: string;
  pass: boolean;
  detail: string;
}

export async function doctor(): Promise<{ ok: boolean; output: string }> {
  const checks: Check[] = [];
  const nodeMajor = Number(/^v(\d+)/u.exec(nodeVersion)?.[1] ?? 0);
  checks.push({ label: "Node.js", pass: nodeMajor >= 24, detail: nodeVersion });
  const npm = await runProcess("npm", ["--version"]);
  checks.push({
    label: "npm",
    pass: npm.exitCode === 0,
    detail: npm.exitCode === 0 ? npm.stdout.trim() : "not found",
  });
  checks.push({ label: "TypeScript", pass: true, detail: ts.version });
  checks.push({
    label: "Platform",
    pass: platform === "linux",
    detail: platform,
  });
  checks.push({ label: "Architecture", pass: arch === "x64", detail: arch });
  const runtimeDirectory = fileURLToPath(
    new URL("../../../runtime/platform/", import.meta.url),
  );
  const runtimeFiles = [
    "include/lots_runtime.h",
    "src/runtime.c",
    "src/gc.c",
    "src/string.c",
    "src/array.c",
    "src/object.c",
    "src/closure.c",
    "src/exception.c",
    "include/lots_value.h",
    "include/lots_dynamic.h",
    "include/lots_json.h",
    "include/lots_type_error.h",
    "src/dynamic_value.c",
    "src/dynamic_operator.c",
    "src/dynamic_object.c",
    "src/dynamic_call.c",
    "src/type_error.c",
    "src/json_parse.c",
    "src/json_stringify.c",
  ];
  let runtimeReady = true;
  for (const file of runtimeFiles) {
    try {
      await access(join(runtimeDirectory, file), constants.R_OK);
    } catch {
      runtimeReady = false;
      break;
    }
  }
  checks.push({
    label: "Runtime",
    pass: runtimeReady,
    detail: runtimeReady
      ? runtimeDirectory
      : "runtime sources missing or unreadable",
  });

  for (const name of ["clang", "gcc"] as const) {
    const compiler = await discoverCompiler({
      ...process.env,
      LOTS_CC: undefined,
      PATH: process.env.PATH,
    });
    const path =
      compiler?.name === name ? compiler.path : await findSpecific(name);
    checks.push({
      label: name,
      pass: path !== undefined,
      detail: path ?? "not found",
    });
  }
  let temporary: string | undefined;
  try {
    temporary = await mkdtemp(join(tmpdir(), "lots-doctor-"));
    checks.push({ label: "Temp dir", pass: true, detail: tmpdir() });
  } catch (error) {
    checks.push({
      label: "Temp dir",
      pass: false,
      detail: error instanceof Error ? error.message : String(error),
    });
  } finally {
    if (temporary) await rm(temporary, { recursive: true, force: true });
  }
  try {
    await access(cwd(), constants.W_OK);
    checks.push({ label: "Output dir", pass: true, detail: cwd() });
  } catch {
    checks.push({ label: "Output dir", pass: false, detail: cwd() });
  }

  const compilerReady = checks.some(
    (check) => (check.label === "clang" || check.label === "gcc") && check.pass,
  );
  const requiredReady = checks
    .filter((check) => check.label !== "clang" && check.label !== "gcc")
    .every((check) => check.pass);
  const ok = compilerReady && requiredReady;
  const width = Math.max(...checks.map((check) => check.label.length)) + 2;
  const lines = [
    "LoTS doctor",
    "",
    ...checks.map(
      (check) =>
        `${check.label.padEnd(width)}${check.pass ? "PASS" : "FAIL"}  ${check.detail}`,
    ),
    "",
    ok ? "Toolchain ready." : "Toolchain is not ready.",
  ];
  return { ok, output: lines.join("\n") };
}

async function findSpecific(
  name: "clang" | "gcc",
): Promise<string | undefined> {
  const result = await runProcess("which", [name]);
  return result.exitCode === 0 ? result.stdout.trim() : undefined;
}
