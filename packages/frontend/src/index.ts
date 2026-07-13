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
    const unsupportedDiagnostic = findUnsupportedDiagnostic(sourceFile);
    if (unsupportedDiagnostic) return { diagnostics: [unsupportedDiagnostic] };

    const tsDiagnostics = [
      ...program.getSyntacticDiagnostics(sourceFile),
      ...program.getSemanticDiagnostics(sourceFile),
    ]
      .filter(
        (diagnostic) =>
          !(
            diagnostic.code === 2584 &&
            ts
              .flattenDiagnosticMessageText(diagnostic.messageText, "\n")
              .includes("console")
          ),
      )
      .map((diagnostic) => convertTypeScriptDiagnostic(diagnostic, sourceFile));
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

function findUnsupportedDiagnostic(
  sourceFile: ts.SourceFile,
): LotsDiagnostic | undefined {
  let result: LotsDiagnostic | undefined;
  const report = (
    code: LotsDiagnostic["code"],
    message: string,
    node: ts.Node,
  ): void => {
    if (result) return;
    const span = sourceSpan(sourceFile, node);
    result = {
      code,
      message,
      location: {
        filePath: span.filePath,
        line: span.line,
        column: span.column,
        length: Math.max(1, span.length),
        excerpt: sourceFile.text.split(/\r?\n/u)[span.line - 1] ?? "",
      },
    };
  };
  const visit = (node: ts.Node): void => {
    if (result) return;
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      report("LOTS1020", "classes are not supported in Milestone 1", node);
      return;
    }
    if (ts.isComputedPropertyName(node)) {
      report("LOTS1024", "computed object properties are not supported", node);
      return;
    }
    if (ts.isSpreadAssignment(node)) {
      report("LOTS1025", "object spread is not supported", node);
      return;
    }
    if (
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node)
    ) {
      report(
        "LOTS1026",
        "object method and accessor syntax is not supported",
        node,
      );
      return;
    }
    if (node.kind === ts.SyntaxKind.ThisKeyword) {
      report("LOTS1014", "lexical this is not supported", node);
      return;
    }
    if (ts.isIdentifier(node) && node.text === "arguments") {
      report("LOTS1015", "arguments is not supported", node);
      return;
    }
    if (
      ts.canHaveModifiers(node) &&
      ts
        .getModifiers(node)
        ?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
    ) {
      report("LOTS1017", "async functions are not supported", node);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return result;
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
  const message = ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n");
  const closureArity = diagnostic.code === 2554;
  return {
    code: closureArity ? "LOTS2005" : "LOTS1001",
    message: closureArity
      ? `invalid function or closure arity: ${message}`
      : `TypeScript TS${diagnostic.code}: ${message}`,
    location: {
      filePath: file.fileName,
      line: location.line + 1,
      column: location.character + 1,
      length: Math.max(1, diagnostic.length ?? 1),
      excerpt,
    },
  };
}
