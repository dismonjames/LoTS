import ts from "typescript";
import type { LotsDiagnostic } from "@lots/diagnostics";
import type { LoModule, LoStatement } from "@lots/loir";
import { sourceSpan } from "./adapter/source-span.js";
import type { FrontendResult } from "./adapter/types.js";
import {
  analyzeCaptures,
  createFunctions,
  discoverProgram,
  finalizeCaptures,
  hasTopLevelClosureRoot,
  lowerFunctionBody,
  rejectModuleBoundary,
} from "./analysis/functions.js";
import { LoweringContext } from "./lowering/context.js";
export class Lowerer extends LoweringContext {
  lower(): FrontendResult {
    try {
      rejectModuleBoundary(this);
      discoverProgram(this);
      analyzeCaptures(this);
      createFunctions(this);
      const postponed = this.infos.filter(hasTopLevelClosureRoot);
      for (const info of this.infos)
        if (!postponed.includes(info)) lowerFunctionBody(this, info);
      this.currentInfo = undefined;
      const statements: LoStatement[] = [];
      for (const statement of this.source.statements) {
        if (
          ts.isFunctionDeclaration(statement) ||
          ts.isInterfaceDeclaration(statement) ||
          ts.isTypeAliasDeclaration(statement)
        )
          continue;
        statements.push(...this.lowerStatement(statement, true));
      }
      for (const info of postponed) lowerFunctionBody(this, info);
      finalizeCaptures(this);
      const span = sourceSpan(this.source, this.source);
      const module: LoModule = {
        functions: this.infos.map((info) => info.fn),
        entry: { kind: "block", statements, span },
        shapes: this.shapes,
        span,
      };
      return { module, diagnostics: [] };
    } catch (error) {
      if (
        error instanceof Error &&
        "diagnostic" in error &&
        typeof error.diagnostic === "object" &&
        error.diagnostic !== null
      )
        return { diagnostics: [error.diagnostic as LotsDiagnostic] };
      throw error;
    }
  }
}
