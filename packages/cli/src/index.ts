#!/usr/bin/env node
import { formatDiagnostics } from "@lots/diagnostics";
import { buildEntry, checkEntry, runEntry } from "./compiler.js";
import { doctor } from "./doctor.js";

const USAGE = `Usage:
  lots build <entry.ts> [-o <path>] [--emit-c] [--debug | --release]
  lots run <entry.ts> [--debug | --release]
  lots check <entry.ts>
  lots doctor`;

interface Parsed {
  command: "build" | "run" | "check" | "doctor";
  entry?: string;
  output?: string;
  emitC: boolean;
  mode: "debug" | "release";
}

async function main(argv: string[]): Promise<number> {
  let parsed: Parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n\n${USAGE}\n`,
    );
    return 2;
  }

  if (parsed.command === "doctor") {
    const result = await doctor();
    process.stdout.write(`${result.output}\n`);
    return result.ok ? 0 : 3;
  }
  if (!parsed.entry) return 2;
  const result =
    parsed.command === "build"
      ? await buildEntry({
          entryPath: parsed.entry,
          ...(parsed.output ? { outputPath: parsed.output } : {}),
          emitC: parsed.emitC,
          mode: parsed.mode,
        })
      : parsed.command === "run"
        ? await runEntry(parsed.entry, parsed.mode)
        : await checkEntry(parsed.entry);
  if (result.diagnostics.length > 0)
    process.stderr.write(`${formatDiagnostics(result.diagnostics)}\n`);
  if (
    result.exitCode === 0 &&
    parsed.command === "build" &&
    result.outputPath
  ) {
    process.stdout.write(`Built ${result.outputPath}\n`);
    if (result.cPath) process.stdout.write(`Emitted C ${result.cPath}\n`);
  }
  return result.exitCode;
}

function parseArgs(argv: string[]): Parsed {
  const command = argv[0];
  if (
    command !== "build" &&
    command !== "run" &&
    command !== "check" &&
    command !== "doctor"
  )
    throw new Error(
      command ? `unknown command: ${command}` : "missing command",
    );
  if (command === "doctor") {
    if (argv.length !== 1) throw new Error("doctor does not accept arguments");
    return { command, emitC: false, mode: "debug" };
  }
  const entry = argv[1];
  if (!entry || entry.startsWith("-"))
    throw new Error(`${command} requires an entry TypeScript file`);
  let output: string | undefined;
  let emitC = false;
  let debug = false;
  let release = false;
  for (let index = 2; index < argv.length; index++) {
    const argument = argv[index];
    if (argument === "-o" || argument === "--output") {
      output = argv[++index];
      if (!output) throw new Error(`${argument} requires a path`);
    } else if (argument === "--emit-c") emitC = true;
    else if (argument === "--debug") debug = true;
    else if (argument === "--release") release = true;
    else throw new Error(`unknown option: ${argument}`);
  }
  if (debug && release)
    throw new Error("--debug and --release are mutually exclusive");
  if (command !== "build" && (output || emitC))
    throw new Error(`${command} does not support build output options`);
  return {
    command,
    entry,
    ...(output ? { output } : {}),
    emitC,
    mode: release ? "release" : "debug",
  };
}

main(process.argv.slice(2))
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    const debug = process.argv.includes("--debug");
    process.stderr.write(
      `LOTS9000: internal compiler failure: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    if (debug && error instanceof Error && error.stack)
      process.stderr.write(`${error.stack}\n`);
    process.exitCode = 4;
  });

export { main, parseArgs };
