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

import type { CFunctionEmitter, EmittedExpression } from "../emitter.js";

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
          `${indent}LotsValue ${statement.variable.cName} = lots_cell_new(${box(expression.value, statement.initializer.type)});`,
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

function cType(type: LoType): string {
  if (type.kind === "number") return "double";
  if (type.kind === "boolean") return "bool";
  if (type.kind === "void") return "void";
  return "LotsValue";
}

function box(value: string, type: LoType): string {
  if (type.kind === "number") return `lots_value_number(${value})`;
  if (type.kind === "boolean") return `lots_value_boolean(${value})`;
  if (
    type.kind === "undefined" ||
    type.kind === "void" ||
    type.kind === "never"
  )
    return "lots_value_undefined()";
  if (type.kind === "null") return value;
  return value;
}

function unbox(value: string, type: LoType): string {
  if (type.kind === "number") return `lots_value_as_number(${value})`;
  if (type.kind === "boolean") return `lots_value_as_boolean(${value})`;
  return value;
}

function checkedUnbox(value: string, type: LoType): string {
  if (type.kind === "number") return `lots_value_require_number(${value})`;
  if (type.kind === "boolean") return `lots_value_require_boolean(${value})`;
  return value;
}

function isBoxedLoType(type: LoType): boolean {
  return (
    type.kind === "any" ||
    type.kind === "unknown" ||
    type.kind === "union" ||
    type.kind === "value"
  );
}

function primitiveLog(value: string, type: LoType): string {
  if (type.kind === "boolean")
    return `printf("%s\\n", ${value} ? "true" : "false");`;
  if (type.kind === "number") {
    return `if (isnan(${value})) printf("NaN\\n"); else if (isinf(${value})) printf("%s\\n", signbit(${value}) ? "-Infinity" : "Infinity"); else printf("%.15g\\n", ${value});`;
  }
  return `(void)(${value});`;
}

function numberLiteral(value: number): string {
  const text = String(value);
  return /[.eE]/u.test(text) ? text : `${text}.0`;
}

function shapeName(id: string): string {
  return `lots_shape_${id.slice("shape_".length)}`;
}

export function escapeCString(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let result = "";
  for (const byte of bytes) {
    if (byte === 0x22) result += '\\"';
    else if (byte === 0x5c) result += "\\\\";
    else if (byte === 0x0a) result += "\\n";
    else if (byte === 0x0d) result += "\\r";
    else if (byte === 0x09) result += "\\t";
    else if (byte >= 0x20 && byte <= 0x7e) result += String.fromCharCode(byte);
    else result += `\\${byte.toString(8).padStart(3, "0")}`;
  }
  return result;
}

export function sanitizeCIdentifier(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_]/gu, "_");
  return `lots_local_${/^[A-Za-z_]/u.test(cleaned) ? cleaned : `_${cleaned}`}`;
}

export function utf16CodeUnits(value: string): readonly number[] {
  return Array.from({ length: value.length }, (_, index) =>
    value.charCodeAt(index),
  );
}

export function deterministicShapeSymbol(shape: LoShape): string {
  return shape.cName;
}
