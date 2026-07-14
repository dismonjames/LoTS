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

export function emitStringLiteral(
  context: CFunctionEmitter,
  value: string,
  type: LoType,
  level: number,
): EmittedExpression {
  const indent = "  ".repeat(level);
  const units = Array.from({ length: value.length }, (_, index) =>
    value.charCodeAt(index),
  );
  const data = context.moduleEmitter.literalName();
  const lines =
    units.length > 0
      ? [
          `${indent}static const uint16_t ${data}[] = {${units.map((unit) => `0x${unit.toString(16).padStart(4, "0")}U`).join(", ")}};`,
        ]
      : [];
  const result = context.managedTemp(
    level,
    `lots_string_new(${units.length > 0 ? data : "NULL"}, ${units.length}U)`,
    lines,
  );
  return { lines: result.lines, value: result.name, type };
}

export function emitUpdate(
  context: CFunctionEmitter,
  expression: Extract<LoExpression, { kind: "update" }>,
  level: number,
): EmittedExpression {
  const indent = "  ".repeat(level);
  const current = context.readTarget(expression.target);
  const oldValue = context.temp("update_old");
  const nextValue = context.temp("update_next");
  const lines: string[] = [
    `${indent}double ${oldValue} = ${current};`,
    `${indent}double ${nextValue} = ${oldValue} ${expression.operator === "++" ? "+" : "-"} 1.0;`,
  ];
  if (
    expression.target.symbol.captured ||
    expression.target.access.kind === "capture"
  ) {
    lines.push(
      `${indent}lots_cell_set(${context.cellTarget(expression.target)}, lots_value_number(${nextValue}));`,
    );
  } else {
    lines.push(`${indent}${expression.target.symbol.cName} = ${nextValue};`);
  }
  return {
    lines,
    value: expression.prefix ? nextValue : oldValue,
    type: expression.type,
  };
}

export function emitBinary(
  context: CFunctionEmitter,
  expression: Extract<LoExpression, { kind: "binary" }>,
  level: number,
): EmittedExpression {
  const indent = "  ".repeat(level);
  const left = context.emitExpression(expression.left, level);
  if (expression.operator === "&&" || expression.operator === "||") {
    const result = context.temp("logical");
    const right = context.emitExpression(expression.right, level + 1);
    return {
      lines: [
        ...left.lines,
        `${indent}bool ${result} = ${left.value};`,
        `${indent}if (${expression.operator === "&&" ? result : `!${result}`}) {`,
        ...right.lines,
        `${indent}  ${result} = ${right.value};`,
        `${indent}}`,
      ],
      value: result,
      type: expression.type,
    };
  }
  const leftTemp = context.materialize(left, level);
  const right = context.emitExpression(expression.right, level);
  const rightTemp = context.materialize(right, level);
  const lines = [...leftTemp.lines, ...rightTemp.lines];
  if (expression.operator === "+" && expression.type.kind === "string") {
    const result = context.managedTemp(
      level,
      `lots_string_concat(${leftTemp.name}, ${rightTemp.name})`,
      lines,
    );
    return { lines: result.lines, value: result.name, type: expression.type };
  }
  if (expression.operator === "===" || expression.operator === "!==") {
    const comparison = isManagedType(expression.left.type)
      ? `lots_value_strict_equal(${box(leftTemp.name, expression.left.type)}, ${box(rightTemp.name, expression.right.type)})`
      : `(${leftTemp.name} == ${rightTemp.name})`;
    return {
      lines,
      value: expression.operator === "!==" ? `(!${comparison})` : comparison,
      type: expression.type,
    };
  }
  if (expression.operator === "%")
    return {
      lines,
      value: `fmod(${leftTemp.name}, ${rightTemp.name})`,
      type: expression.type,
    };
  return {
    lines,
    value: `(${leftTemp.name} ${expression.operator} ${rightTemp.name})`,
    type: expression.type,
  };
}

export function emitDirectCall(
  context: CFunctionEmitter,
  expression: Extract<LoExpression, { kind: "call" }>,
  level: number,
): EmittedExpression {
  const indent = "  ".repeat(level);
  const lines: string[] = [];
  const args: string[] = [];
  const fn = context.moduleEmitter.functionById(expression.functionId);
  for (const [index, argument] of expression.arguments.entries()) {
    const emitted = context.emitExpression(argument, level);
    const materialized = context.materialize(emitted, level);
    lines.push(...materialized.lines);
    const expected = fn.parameters[index]?.type ?? argument.type;
    args.push(
      isBoxedLoType(expected)
        ? box(materialized.name, argument.type)
        : materialized.name,
    );
  }
  const call = `${expression.cName}(${args.join(", ")})`;
  if (expression.type.kind === "void")
    return {
      lines: [...lines, `${indent}${call};`],
      value: "",
      type: expression.type,
    };
  if (isManagedType(expression.type)) {
    const result = context.managedTemp(level, call, lines);
    return { lines: result.lines, value: result.name, type: expression.type };
  }
  return { lines, value: call, type: expression.type };
}

export function emitIndirectCall(
  context: CFunctionEmitter,
  expression: Extract<LoExpression, { kind: "indirect-call" }>,
  level: number,
): EmittedExpression {
  const indent = "  ".repeat(level);
  const callee = context.emitExpression(expression.callee, level);
  const lines = [...callee.lines];
  const args = context.temp("call_args");
  if (expression.arguments.length > 0) {
    lines.push(`${indent}LotsValue ${args}[${expression.arguments.length}];`);
  }
  for (const [index, argument] of expression.arguments.entries()) {
    const emitted = context.emitExpression(argument, level);
    lines.push(
      ...emitted.lines,
      `${indent}${args}[${index}] = ${box(emitted.value, argument.type)};`,
    );
  }
  const raw = `lots_closure_call(${callee.value}, ${expression.arguments.length}U, ${expression.arguments.length > 0 ? args : "NULL"})`;
  if (expression.type.kind === "void")
    return {
      lines: [...lines, `${indent}(void)${raw};`],
      value: "",
      type: expression.type,
    };
  if (isManagedType(expression.type)) {
    const result = context.managedTemp(level, raw, lines);
    return { lines: result.lines, value: result.name, type: expression.type };
  }
  return { lines, value: unbox(raw, expression.type), type: expression.type };
}

export function emitClosure(
  context: CFunctionEmitter,
  expression: Extract<LoExpression, { kind: "closure" }>,
  level: number,
): EmittedExpression {
  const indent = "  ".repeat(level);
  const fn = context.moduleEmitter.functionById(expression.functionId);
  const captures = context.temp("captures");
  const lines: string[] = [];
  if (expression.captures.length > 0) {
    lines.push(
      `${indent}LotsValue ${captures}[${expression.captures.length}];`,
    );
    for (const [index, capture] of expression.captures.entries()) {
      lines.push(
        `${indent}${captures}[${index}] = ${context.captureCell(capture)};`,
      );
    }
  }
  const helper = fn.closure ? fn.cName : `${fn.cName}_boxed`;
  const result = context.managedTemp(
    level,
    `lots_closure_new(${helper}, ${fn.parameters.length}U, ${expression.captures.length}U, ${expression.captures.length > 0 ? captures : "NULL"})`,
    lines,
  );
  return { lines: result.lines, value: result.name, type: expression.type };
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
