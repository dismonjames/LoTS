export type Command = "build" | "run" | "check" | "doctor";

export interface ParsedArguments {
  command: Command;
  entry?: string;
  output?: string;
  emitC: boolean;
  mode: "debug" | "release";
}

export function parseArgs(argv: string[]): ParsedArguments {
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
