import {
  isManagedType,
  type LoBlock,
  type LoCapture,
  type LoExpression,
  type LoFunction,
  type LoStatement,
  type LoTarget,
  type LoType,
} from "@lots/loir";
import type { EmittedExpression } from "../emitter.js";
import type { CModuleEmitter } from "./module-emitter.js";
import { box, cType, unbox } from "./c-values.js";
import * as statements from "./statements.js";
import * as exceptions from "./exceptions.js";
import * as primary from "./primary.js";
import * as values from "./values.js";
import * as dynamic from "./dynamic.js";
import * as utilities from "./utilities.js";

export class CFunctionEmitter {
  public nextTemporary = 1;
  public functionRoot = "lots_root_function";

  constructor(
    public readonly moduleEmitter: CModuleEmitter,
    public readonly fn: LoFunction | undefined,
  ) {}

  emit(): string[] {
    if (!this.fn) return [];
    const lines = [`${this.moduleEmitter.signatureText(this.fn)} {`];
    if (this.fn.closure) {
      lines.push("  (void)lots_argc;");
      if (this.fn.parameters.length === 0)
        lines.push("  (void)lots_arguments;");
      if (this.fn.captures.length === 0)
        lines.push("  (void)lots_environment;");
      lines.push("  size_t lots_root_function = lots_root_depth();");
    } else if (this.moduleEmitter.usesRuntime()) {
      lines.push("  size_t lots_root_function = lots_root_depth();");
    }
    for (const [index, parameter] of this.fn.parameters.entries()) {
      const incoming = this.fn.closure
        ? unbox(`lots_arguments[${index}]`, parameter.type)
        : `${parameter.cName}_argument`;
      if (parameter.captured) {
        lines.push(
          `  LotsValue ${parameter.cName} = lots_cell_new(${box(incoming, parameter.type)});`,
          `  lots_root_push(&${parameter.cName});`,
        );
      } else {
        lines.push(
          `  ${cType(parameter.type)} ${parameter.cName} = ${incoming};`,
        );
        if (isManagedType(parameter.type))
          lines.push(`  lots_root_push(&${parameter.cName});`);
        else lines.push(`  (void)${parameter.cName};`);
      }
    }
    lines.push(...this.emitBlockContents(this.fn.body, 1));
    if (this.fn.closure)
      lines.push(
        "  lots_root_restore(lots_root_function);",
        "  return lots_value_undefined();",
      );
    else if (this.fn.returnType.kind === "void") {
      if (this.moduleEmitter.usesRuntime())
        lines.push("  lots_root_restore(lots_root_function);");
      lines.push("  return;");
    }
    lines.push("}");
    return lines;
  }

  emitBlockContents(block: LoBlock, level: number): string[] {
    return block.statements.flatMap((statement) =>
      this.emitStatement(statement, level),
    );
  }
  emitStatement(statement: LoStatement, level: number): string[] {
    return statements.emitStatement(this, statement, level);
  }
  emitScopedBlock(block: LoBlock, level: number): string[] {
    return statements.emitScopedBlock(this, block, level);
  }
  emitAssignment(
    statement: Extract<LoStatement, { kind: "assignment" }>,
    level: number,
  ): string[] {
    return statements.emitAssignment(this, statement, level);
  }
  emitReturn(
    statement: Extract<LoStatement, { kind: "return" }>,
    level: number,
  ): string[] {
    return statements.emitReturn(this, statement, level);
  }
  emitTry(
    statement: Extract<LoStatement, { kind: "try" }>,
    level: number,
  ): string[] {
    return exceptions.emitTry(this, statement, level);
  }
  emitTryCatchCore(
    statement: Extract<LoStatement, { kind: "try" }>,
    level: number,
    id: string,
  ): string[] {
    return exceptions.emitTryCatchCore(this, statement, level, id);
  }
  emitExpression(expression: LoExpression, level: number): EmittedExpression {
    return primary.emitExpression(this, expression, level);
  }
  emitDynamicBinary(
    expression: Extract<LoExpression, { kind: "dynamic-binary" }>,
    level: number,
  ): EmittedExpression {
    return dynamic.emitDynamicBinary(this, expression, level);
  }
  emitDynamicCall(
    expression: Extract<LoExpression, { kind: "dynamic-call" }>,
    level: number,
  ): EmittedExpression {
    return dynamic.emitDynamicCall(this, expression, level);
  }
  emitStringLiteral(
    value: string,
    type: LoType,
    level: number,
  ): EmittedExpression {
    return values.emitStringLiteral(this, value, type, level);
  }
  emitUpdate(
    expression: Extract<LoExpression, { kind: "update" }>,
    level: number,
  ): EmittedExpression {
    return values.emitUpdate(this, expression, level);
  }
  emitBinary(
    expression: Extract<LoExpression, { kind: "binary" }>,
    level: number,
  ): EmittedExpression {
    return values.emitBinary(this, expression, level);
  }
  emitDirectCall(
    expression: Extract<LoExpression, { kind: "call" }>,
    level: number,
  ): EmittedExpression {
    return values.emitDirectCall(this, expression, level);
  }
  emitIndirectCall(
    expression: Extract<LoExpression, { kind: "indirect-call" }>,
    level: number,
  ): EmittedExpression {
    return values.emitIndirectCall(this, expression, level);
  }
  emitClosure(
    expression: Extract<LoExpression, { kind: "closure" }>,
    level: number,
  ): EmittedExpression {
    return values.emitClosure(this, expression, level);
  }
  captureCell(capture: LoCapture): string {
    return utilities.captureCell(this, capture);
  }
  readTarget(target: LoTarget): string {
    return utilities.readTarget(this, target);
  }
  cellTarget(target: LoTarget): string {
    return utilities.cellTarget(this, target);
  }
  rootBase(level: number): { open: string[]; restore: string[] } {
    return utilities.rootBase(this, level);
  }
  materialize(
    expression: EmittedExpression,
    level: number,
  ): { lines: string[]; name: string } {
    return utilities.materialize(this, expression, level);
  }
  managedTemp(
    level: number,
    value: string,
    lines: string[],
  ): { lines: string[]; name: string } {
    return utilities.managedTemp(this, level, value, lines);
  }
  temp(label: string): string {
    return utilities.temp(this, label);
  }
}
