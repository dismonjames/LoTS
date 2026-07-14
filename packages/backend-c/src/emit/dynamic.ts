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

export function emitDynamicBinary(
  context: CFunctionEmitter,
  expression: Extract<LoExpression, { kind: "dynamic-binary" }>,
  level: number,
): EmittedExpression {
  const indent = "  ".repeat(level);
  const left = context.emitExpression(expression.left, level);
  const leftTemp = context.materialize(left, level);
  if (expression.operator === "&&" || expression.operator === "||") {
    const result = context.temp("dynamic_logical");
    const right = context.emitExpression(expression.right, level + 1);
    return {
      lines: [
        ...leftTemp.lines,
        `${indent}LotsValue ${result} = ${box(leftTemp.name, expression.left.type)};`,
        `${indent}if (${expression.operator === "&&" ? "" : "!"}lots_value_truthy(${result})) {`,
        ...right.lines,
        `${indent}  ${result} = ${box(right.value, expression.right.type)};`,
        `${indent}}`,
      ],
      value: checkedUnbox(result, expression.type),
      type: expression.type,
    };
  }
  const right = context.emitExpression(expression.right, level);
  const rightTemp = context.materialize(right, level);
  const raw = `lots_value_binary("${expression.operator}", ${box(leftTemp.name, expression.left.type)}, ${box(rightTemp.name, expression.right.type)})`;
  if (isManagedType(expression.type)) {
    const result = context.managedTemp(level, raw, [
      ...leftTemp.lines,
      ...rightTemp.lines,
    ]);
    return { lines: result.lines, value: result.name, type: expression.type };
  }
  return {
    lines: [...leftTemp.lines, ...rightTemp.lines],
    value: checkedUnbox(raw, expression.type),
    type: expression.type,
  };
}

export function emitDynamicCall(
  context: CFunctionEmitter,
  expression: Extract<LoExpression, { kind: "dynamic-call" }>,
  level: number,
): EmittedExpression {
  const indent = "  ".repeat(level);
  const callee = context.emitExpression(expression.callee, level);
  const args = context.temp("dynamic_args");
  const lines = [...callee.lines];
  if (expression.arguments.length > 0)
    lines.push(`${indent}LotsValue ${args}[${expression.arguments.length}];`);
  expression.arguments.forEach((argument, index) => {
    const value = context.emitExpression(argument, level);
    lines.push(
      ...value.lines,
      `${indent}${args}[${index}] = ${box(value.value, argument.type)};`,
    );
  });
  const raw = `lots_dynamic_call(${box(callee.value, expression.callee.type)}, ${expression.arguments.length}U, ${expression.arguments.length > 0 ? args : "NULL"})`;
  if (isManagedType(expression.type)) {
    const result = context.managedTemp(level, raw, lines);
    return { lines: result.lines, value: result.name, type: expression.type };
  }
  return {
    lines,
    value: checkedUnbox(raw, expression.type),
    type: expression.type,
  };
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
