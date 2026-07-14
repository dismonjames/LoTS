#!/usr/bin/env node
import { formatDiagnostics } from "@lots/diagnostics";
import { buildEntry, checkEntry, runEntry } from "@lots/compiler";
import { doctor } from "./doctor.js";
import {
  parseArgs,
  type ParsedArguments,
} from "./arguments/parse-arguments.js";
import { inspectGraph, inspectResolution } from "./commands/inspect-command.js";

const USAGE = `Usage:
  lots build <entry.ts> [-o <path>] [--emit-c] [--debug | --release]
  lots run <entry.ts> [--debug | --release]
  lots check <entry.ts>
  lots doctor`;

async function main(argv: string[]): Promise<number> {
  if (argv[0] === "inspect") {
    const json = argv.includes("--json");
    if (argv[1] === "graph" && argv[2])
      process.stdout.write(`${inspectGraph(argv[2], json)}\n`);
    else if (argv[1] === "resolution" && argv[2] && argv.includes("--from")) {
      const from = argv[argv.indexOf("--from") + 1];
      if (!from) return 2;
      process.stdout.write(`${inspectResolution(argv[2], from, json)}\n`);
    } else return 2;
    return 0;
  }
  let parsed: ParsedArguments;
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
