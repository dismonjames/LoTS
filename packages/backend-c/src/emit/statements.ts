/* eslint-disable @typescript-eslint/no-unused-vars */
import type {
  LoBlock,
  LoCapture,
  LoExpression,
  LoFunction,
  LoModule,
  LoShape,
  LoStatement,
  LoTarget,
  LoType,
} from "@lots/loir";
import { isManagedType } from "@lots/loir";

import type { EmittedExpression } from "../emitter.js";
import type { CFunctionEmitter } from "./function-emitter.js";
import {
  box,
  cType,
  isBoxedLoType,
  primitiveLog,
  shapeName,
} from "./c-values.js";

export function emitStatement(
  context: CFunctionEmitter,
  statement: LoStatement,
  level: number,
): string[] {
  const indent = "  ".repeat(level);
  switch (statement.kind) {
    case "variable": {
      const base = context.rootBase(level);
      const expression = context.emitExpression(statement.initializer, level);
      if (statement.variable.captured) {
        return [
          ...base.open,
          ...expression.lines,
          `${indent}${context.moduleEmitter.isGlobal(statement.variable.cName) ? "" : "LotsValue "}${statement.variable.cName} = lots_cell_new(${box(expression.value, statement.initializer.type)});`,
          ...base.restore,
          `${indent}lots_root_push(&${statement.variable.cName});`,
        ];
      }
      return [
        ...base.open,
        ...expression.lines,
        `${indent}${cType(statement.variable.type)} ${statement.variable.cName} = ${isBoxedLoType(statement.variable.type) ? box(expression.value, statement.initializer.type) : expression.value};`,
        ...base.restore,
        ...(isManagedType(statement.variable.type)
          ? [`${indent}lots_root_push(&${statement.variable.cName});`]
          : [`${indent}(void)${statement.variable.cName};`]),
      ];
    }
    case "expression": {
      const base = context.rootBase(level);
      const expression = context.emitExpression(statement.expression, level);
      return [
        ...base.open,
        ...expression.lines,
        ...(expression.value ? [`${indent}(void)(${expression.value});`] : []),
        ...base.restore,
      ];
    }
    case "assignment":
      return context.emitAssignment(statement, level);
    case "property-assignment": {
      const base = context.rootBase(level);
      const object = context.emitExpression(statement.object, level);
      const value = context.emitExpression(statement.value, level);
      const shape = shapeName(statement.shapeId);
      return [
        ...base.open,
        ...object.lines,
        ...value.lines,
        `${indent}lots_object_set(${object.value}, &${shape}, ${statement.slot}U, ${box(value.value, statement.value.type)});`,
        ...base.restore,
      ];
    }
    case "index-assignment": {
      const base = context.rootBase(level);
      const array = context.emitExpression(statement.array, level);
      const index = context.emitExpression(statement.index, level);
      const value = context.emitExpression(statement.value, level);
      return [
        ...base.open,
        ...array.lines,
        ...index.lines,
        ...value.lines,
        `${indent}lots_array_set(${array.value}, ${index.value}, ${box(value.value, statement.value.type)});`,
        ...base.restore,
      ];
    }
    case "console-log": {
      const base = context.rootBase(level);
      const expression = context.emitExpression(statement.value, level);
      const materialized = context.materialize(expression, level);
      const call = isManagedType(statement.value.type)
        ? `lots_log_value(${box(materialized.name, statement.value.type)});`
        : primitiveLog(materialized.name, statement.value.type);
      return [
        ...base.open,
        ...materialized.lines,
        `${indent}${call}`,
        ...base.restore,
      ];
    }
    case "if": {
      const base = context.rootBase(level);
      const condition = context.emitExpression(statement.condition, level);
      const lines = [
        ...base.open,
        ...condition.lines,
        `${indent}bool ${context.temp("condition")} = ${condition.value};`,
      ];
      const saved = lines[lines.length - 1]?.match(/bool (\S+) =/u)?.[1];
      lines.push(
        ...base.restore,
        `${indent}if (${saved ?? condition.value}) {`,
        ...context.emitScopedBlock(statement.thenBlock, level + 1),
        `${indent}}`,
      );
      if (statement.elseBlock)
        lines.push(
          `${indent}else {`,
          ...context.emitScopedBlock(statement.elseBlock, level + 1),
          `${indent}}`,
        );
      return lines;
    }
    case "while": {
      const conditionBase = context.temp("roots");
      const condition = context.emitExpression(statement.condition, level + 1);
      return [
        `${indent}while (true) {`,
        ...(context.moduleEmitter.usesRuntime()
          ? [`${indent}  size_t ${conditionBase} = lots_root_depth();`]
          : []),
        ...condition.lines,
        `${indent}  bool ${conditionBase}_value = ${condition.value};`,
        ...(context.moduleEmitter.usesRuntime()
          ? [`${indent}  lots_root_restore(${conditionBase});`]
          : []),
        `${indent}  if (!${conditionBase}_value) break;`,
        ...context.emitScopedBlock(statement.body, level + 1),
        `${indent}}`,
      ];
    }
    case "for": {
      const lines = [`${indent}{`];
      const scope = context.temp("roots");
      if (context.moduleEmitter.usesRuntime())
        lines.push(`${indent}  size_t ${scope} = lots_root_depth();`);
      if (statement.initializer)
        lines.push(...context.emitStatement(statement.initializer, level + 1));
      lines.push(`${indent}  while (true) {`);
      if (statement.condition) {
        const base = context.temp("roots");
        const condition = context.emitExpression(
          statement.condition,
          level + 2,
        );
        if (context.moduleEmitter.usesRuntime())
          lines.push(`${indent}    size_t ${base} = lots_root_depth();`);
        lines.push(
          ...condition.lines,
          `${indent}    bool ${base}_value = ${condition.value};`,
        );
        if (context.moduleEmitter.usesRuntime())
          lines.push(`${indent}    lots_root_restore(${base});`);
        lines.push(`${indent}    if (!${base}_value) break;`);
      }
      lines.push(...context.emitScopedBlock(statement.body, level + 2));
      if (statement.incrementor)
        lines.push(...context.emitStatement(statement.incrementor, level + 2));
      lines.push(`${indent}  }`);
      if (context.moduleEmitter.usesRuntime())
        lines.push(`${indent}  lots_root_restore(${scope});`);
      lines.push(`${indent}}`);
      return lines;
    }
    case "return":
      return context.emitReturn(statement, level);
    case "throw": {
      const expression = context.emitExpression(statement.value, level);
      return [
        ...expression.lines,
        `${indent}lots_throw(${box(expression.value, statement.value.type)});`,
      ];
    }
    case "try":
      return context.emitTry(statement, level);
    case "block":
      return [
        `${indent}{`,
        ...context.emitScopedBlock(statement, level + 1),
        `${indent}}`,
      ];
  }
}

export function emitScopedBlock(
  context: CFunctionEmitter,
  block: LoBlock,
  level: number,
): string[] {
  if (!context.moduleEmitter.usesRuntime())
    return context.emitBlockContents(block, level);
  const indent = "  ".repeat(level);
  const root = context.temp("scope_roots");
  return [
    `${indent}size_t ${root} = lots_root_depth();`,
    ...context.emitBlockContents(block, level),
    `${indent}lots_root_restore(${root});`,
  ];
}

export function emitAssignment(
  context: CFunctionEmitter,
  statement: Extract<LoStatement, { kind: "assignment" }>,
  level: number,
): string[] {
  const indent = "  ".repeat(level);
  const base = context.rootBase(level);
  const expression = context.emitExpression(statement.value, level);
  const target = context.readTarget(statement.target);
  let value = expression.value;
  const lines = [...base.open];
  if (statement.operator !== "=") {
    const original = context.temp("original");
    lines.push(
      `${indent}${cType(statement.target.symbol.type)} ${original} = ${target};`,
    );
    value = `(${original} ${statement.operator.slice(0, 1)} ${value})`;
  }
  lines.push(...expression.lines);
  if (
    statement.target.symbol.captured ||
    statement.target.access.kind === "capture"
  ) {
    lines.push(
      `${indent}lots_cell_set(${context.cellTarget(statement.target)}, ${box(value, statement.value.type)});`,
    );
  } else {
    lines.push(
      `${indent}${statement.target.symbol.cName} = ${isBoxedLoType(statement.target.symbol.type) ? box(value, statement.value.type) : value};`,
    );
  }
  lines.push(...base.restore);
  return lines;
}

export function emitReturn(
  context: CFunctionEmitter,
  statement: Extract<LoStatement, { kind: "return" }>,
  level: number,
): string[] {
  const indent = "  ".repeat(level);
  if (!statement.value) {
    if (context.moduleEmitter.usesRuntime())
      return [
        `${indent}lots_root_restore(${context.functionRoot});`,
        `${indent}${context.fn?.closure ? "return lots_value_undefined();" : "return;"}`,
      ];
    return [`${indent}return;`];
  }
  const expression = context.emitExpression(statement.value, level);
  const result = context.temp("return");
  if (context.fn?.closure) {
    return [
      ...expression.lines,
      `${indent}LotsValue ${result} = ${box(expression.value, statement.value.type)};`,
      `${indent}lots_root_restore(${context.functionRoot});`,
      `${indent}return ${result};`,
    ];
  }
  const returnType = context.fn?.returnType ?? statement.value.type;
  const returnValue = isBoxedLoType(returnType)
    ? box(expression.value, statement.value.type)
    : expression.value;
  return [
    ...expression.lines,
    `${indent}${cType(returnType)} ${result} = ${returnValue};`,
    ...(context.moduleEmitter.usesRuntime()
      ? [`${indent}lots_root_restore(${context.functionRoot});`]
      : []),
    `${indent}return ${result};`,
  ];
}
