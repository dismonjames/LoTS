import { existsSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { Lowerer } from "../lowerer.js";
import type { FrontendResult, TypeScriptFrontend } from "./types.js";
import { convertTypeScriptDiagnostic } from "./diagnostics.js";
import {
  findModuleBoundaryDiagnostic,
  findUnsupportedDiagnostic,
} from "./validation.js";

export class OfficialTypeScriptFrontend implements TypeScriptFrontend {
  analyze(entryPath: string): FrontendResult {
    const absolutePath = resolve(entryPath);
    if (!existsSync(absolutePath))
      return {
        diagnostics: [
          {
            code: "LOTS1000",
            message: `entry file does not exist: ${absolutePath}`,
          },
        ],
      };
    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      lib: ["lib.es2022.d.ts"],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noImplicitAny: true,
      noImplicitReturns: true,
      useUnknownInCatchVariables: false,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    };
    const program = ts.createProgram({ rootNames: [absolutePath], options });
    const sourceFile = program.getSourceFile(absolutePath);
    if (!sourceFile)
      return {
        diagnostics: [
          {
            code: "LOTS9001",
            message: `TypeScript did not load entry file: ${absolutePath}`,
          },
        ],
      };
    const boundary = findModuleBoundaryDiagnostic(sourceFile);
    if (boundary) return { diagnostics: [boundary] };
    const unsupported = findUnsupportedDiagnostic(sourceFile);
    if (unsupported) return { diagnostics: [unsupported] };
    const diagnostics = [
      ...program.getSyntacticDiagnostics(sourceFile),
      ...program.getSemanticDiagnostics(sourceFile),
    ]
      .filter(
        (item) =>
          !(
            item.code === 2584 &&
            ts
              .flattenDiagnosticMessageText(item.messageText, "\n")
              .includes("console")
          ),
      )
      .map((item) => convertTypeScriptDiagnostic(item, sourceFile));
    if (diagnostics.length > 0) return { diagnostics };
    return new Lowerer(program.getTypeChecker(), sourceFile).lower();
  }
}

export function analyze(entryPath: string): FrontendResult {
  return new OfficialTypeScriptFrontend().analyze(entryPath);
}
