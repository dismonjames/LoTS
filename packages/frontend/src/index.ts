import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import type { LotsDiagnostic } from "@lots/diagnostics";
import type { LoModule } from "@lots/loir";
import { Lowerer } from "./lowerer.js";

export interface FrontendResult {
  module?: LoModule;
  diagnostics: LotsDiagnostic[];
}

export interface TypeScriptFrontend {
  analyze(entryPath: string): FrontendResult;
}

export class OfficialTypeScriptFrontend implements TypeScriptFrontend {
  analyze(entryPath: string): FrontendResult {
    const absolutePath = resolve(entryPath);
    if (!existsSync(absolutePath)) {
      return {
        diagnostics: [
          {
            code: "LOTS1000",
            message: `entry file does not exist: ${absolutePath}`,
          },
        ],
      };
    }

    const options: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      strict: true,
      noImplicitAny: true,
      noImplicitReturns: true,
      noEmit: true,
      skipLibCheck: true,
      types: [],
    };
    const program = ts.createProgram({ rootNames: [absolutePath], options });
    const sourceFile = program.getSourceFile(absolutePath);
    if (!sourceFile) {
      return {
        diagnostics: [
          {
            code: "LOTS9001",
            message: `TypeScript did not load entry file: ${absolutePath}`,
          },
        ],
      };
    }

    const boundaryDiagnostic = findModuleBoundaryDiagnostic(sourceFile);
    if (boundaryDiagnostic) return { diagnostics: [boundaryDiagnostic] };

    const tsDiagnostics = [
      ...program.getSyntacticDiagnostics(sourceFile),
      ...program.getSemanticDiagnostics(sourceFile),
    ].map((diagnostic) => convertTypeScriptDiagnostic(diagnostic, sourceFile));
    if (tsDiagnostics.length > 0) return { diagnostics: tsDiagnostics };

    const lowerer = new Lowerer(program.getTypeChecker(), sourceFile);
    return lowerer.lower();
  }
}

function findModuleBoundaryDiagnostic(
  sourceFile: ts.SourceFile,
): LotsDiagnostic | undefined {
  for (const statement of sourceFile.statements) {
    const moduleSyntax =
      ts.isImportDeclaration(statement) ||
      ts.isImportEqualsDeclaration(statement) ||
      ts.isExportDeclaration(statement) ||
      ts.isExportAssignment(statement) ||
      (ts.canHaveModifiers(statement) &&
        ts
          .getModifiers(statement)
          ?.some(
            (modifier) =>
              modifier.kind === ts.SyntaxKind.ExportKeyword ||
              modifier.kind === ts.SyntaxKind.DefaultKeyword,
          ));
    if (!moduleSyntax) continue;
    const span = sourceSpan(sourceFile, statement);
    return {
      code: "LOTS1002",
      message: "imports and exports are not supported in Milestone 0",
      location: {
        filePath: span.filePath,
        line: span.line,
        column: span.column,
        length: Math.max(1, span.length),
        excerpt: sourceFile.text.split(/\r?\n/u)[span.line - 1] ?? "",
      },
    };
  }
  return undefined;
}

export function analyze(entryPath: string): FrontendResult {
  return new OfficialTypeScriptFrontend().analyze(entryPath);
}

export function sourceSpan(sourceFile: ts.SourceFile, node: ts.Node) {
  const start = node.getStart(sourceFile);
  const location = sourceFile.getLineAndCharacterOfPosition(start);
  return {
    filePath: sourceFile.fileName,
    start,
    length: node.getEnd() - start,
    line: location.line + 1,
    column: location.character + 1,
  };
}

function convertTypeScriptDiagnostic(
  diagnostic: ts.Diagnostic,
  fallback: ts.SourceFile,
): LotsDiagnostic {
  const file = diagnostic.file ?? fallback;
  const start = diagnostic.start ?? 0;
  const location = file.getLineAndCharacterOfPosition(start);
  const source = readFileSync(file.fileName, "utf8");
  const excerpt = source.split(/\r?\n/u)[location.line] ?? "";
  return {
    code: "LOTS1001",
    message: `TypeScript TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`,
    location: {
      filePath: file.fileName,
      line: location.line + 1,
      column: location.character + 1,
      length: Math.max(1, diagnostic.length ?? 1),
      excerpt,
    },
  };
}
