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

export function emitExpression(
  context: CFunctionEmitter,
  expression: LoExpression,
  level: number,
): EmittedExpression {
  const indent = "  ".repeat(level);
  switch (expression.kind) {
    case "number":
      return {
        lines: [],
        value: numberLiteral(expression.value),
        type: expression.type,
      };
    case "boolean":
      return {
        lines: [],
        value: expression.value ? "true" : "false",
        type: expression.type,
      };
    case "null":
      return { lines: [], value: "lots_value_null()", type: expression.type };
    case "undefined":
      return {
        lines: [],
        value: "lots_value_undefined()",
        type: expression.type,
      };
    case "string":
      return context.emitStringLiteral(
        expression.value,
        expression.type,
        level,
      );
    case "reference":
      return {
        lines: [],
        value: context.readTarget(expression.target),
        type: expression.type,
      };
    case "unary": {
      const operand = context.emitExpression(expression.operand, level);
      return {
        lines: operand.lines,
        value: `(${expression.operator}${operand.value})`,
        type: expression.type,
      };
    }
    case "update":
      return context.emitUpdate(expression, level);
    case "binary":
      return context.emitBinary(expression, level);
    case "call":
      return context.emitDirectCall(expression, level);
    case "indirect-call":
      return context.emitIndirectCall(expression, level);
    case "array": {
      const lines: string[] = [];
      const values = context.temp("array_values");
      lines.push(
        `${indent}LotsValue ${values}[${Math.max(1, expression.elements.length)}];`,
      );
      for (const [index, element] of expression.elements.entries()) {
        const emitted = context.emitExpression(element, level);
        lines.push(
          ...emitted.lines,
          `${indent}${values}[${index}] = ${box(emitted.value, element.type)};`,
        );
      }
      const result = context.managedTemp(
        level,
        `lots_array_new(${expression.elements.length}U, ${expression.elements.length > 0 ? values : "NULL"})`,
        lines,
      );
      return {
        lines: result.lines,
        value: result.name,
        type: expression.type,
      };
    }
    case "object": {
      const lines: string[] = [];
      const values = context.temp("object_values");
      lines.push(
        `${indent}LotsValue ${values}[${Math.max(1, expression.properties.length)}];`,
      );
      for (const property of expression.properties) {
        const emitted = context.emitExpression(property.value, level);
        lines.push(
          ...emitted.lines,
          `${indent}${values}[${property.slot}] = ${box(emitted.value, property.value.type)};`,
        );
      }
      const result = context.managedTemp(
        level,
        `lots_object_new(&${expression.cShapeName}, ${expression.properties.length > 0 ? values : "NULL"})`,
        lines,
      );
      return {
        lines: result.lines,
        value: result.name,
        type: expression.type,
      };
    }
    case "property": {
      const object = context.emitExpression(expression.object, level);
      const raw = `lots_object_get(${object.value}, &${shapeName(expression.shapeId)}, ${expression.slot}U)`;
      return {
        lines: object.lines,
        value: unbox(raw, expression.type),
        type: expression.type,
      };
    }
    case "index": {
      const array = context.emitExpression(expression.array, level);
      const index = context.emitExpression(expression.index, level);
      const raw = `lots_array_get(${array.value}, ${index.value})`;
      return {
        lines: [...array.lines, ...index.lines],
        value: unbox(raw, expression.type),
        type: expression.type,
      };
    }
    case "length": {
      const value = context.emitExpression(expression.value, level);
      const call =
        expression.targetKind === "string"
          ? "lots_string_length"
          : "lots_array_length";
      return {
        lines: value.lines,
        value: `${call}(${value.value})`,
        type: expression.type,
      };
    }
    case "array-push": {
      const array = context.emitExpression(expression.array, level);
      const value = context.emitExpression(expression.value, level);
      return {
        lines: [...array.lines, ...value.lines],
        value: `lots_array_push(${array.value}, ${box(value.value, expression.value.type)})`,
        type: expression.type,
      };
    }
    case "closure":
      return context.emitClosure(expression, level);
    case "new-error": {
      const message = context.emitExpression(expression.message, level);
      const result = context.managedTemp(
        level,
        `lots_error_new(${message.value})`,
        message.lines,
      );
      return {
        lines: result.lines,
        value: result.name,
        type: expression.type,
      };
    }
    case "error-message": {
      const error = context.emitExpression(expression.error, level);
      return {
        lines: error.lines,
        value: `lots_error_message(${error.value})`,
        type: expression.type,
      };
    }
    case "box": {
      const value = context.emitExpression(expression.value, level);
      return {
        lines: value.lines,
        value: box(value.value, expression.value.type),
        type: expression.type,
      };
    }
    case "checked-unbox": {
      const value = context.emitExpression(expression.value, level);
      return {
        lines: value.lines,
        value: checkedUnbox(value.value, expression.type),
        type: expression.type,
      };
    }
    case "truthiness": {
      const value = context.emitExpression(expression.value, level);
      return {
        lines: value.lines,
        value: `lots_value_truthy(${box(value.value, expression.value.type)})`,
        type: expression.type,
      };
    }
    case "dynamic-unary": {
      const value = context.emitExpression(expression.operand, level);
      if (expression.operator === "typeof") {
        const result = context.managedTemp(
          level,
          `lots_value_typeof(${box(value.value, expression.operand.type)})`,
          value.lines,
        );
        return {
          lines: result.lines,
          value: result.name,
          type: expression.type,
        };
      }
      const raw = `lots_value_unary("${expression.operator}", ${box(value.value, expression.operand.type)})`;
      return {
        lines: value.lines,
        value: checkedUnbox(raw, expression.type),
        type: expression.type,
      };
    }
    case "dynamic-binary":
      return context.emitDynamicBinary(expression, level);
    case "dynamic-property": {
      const object = context.emitExpression(expression.object, level);
      const key = context.emitExpression(expression.key, level);
      const raw = `lots_dynamic_get(${box(object.value, expression.object.type)}, ${box(key.value, expression.key.type)})`;
      return {
        lines: [...object.lines, ...key.lines],
        value: checkedUnbox(raw, expression.type),
        type: expression.type,
      };
    }
    case "dynamic-set": {
      const object = context.emitExpression(expression.object, level);
      const key = context.emitExpression(expression.key, level);
      const value = context.emitExpression(expression.value, level);
      return {
        lines: [...object.lines, ...key.lines, ...value.lines],
        value: `lots_dynamic_set(${box(object.value, expression.object.type)}, ${box(key.value, expression.key.type)}, ${box(value.value, expression.value.type)})`,
        type: expression.type,
      };
    }
    case "dynamic-delete": {
      const object = context.emitExpression(expression.object, level);
      const key = context.emitExpression(expression.key, level);
      return {
        lines: [...object.lines, ...key.lines],
        value: `lots_dynamic_delete(${box(object.value, expression.object.type)}, ${box(key.value, expression.key.type)})`,
        type: expression.type,
      };
    }
    case "dynamic-in": {
      const key = context.emitExpression(expression.key, level);
      const object = context.emitExpression(expression.object, level);
      return {
        lines: [...key.lines, ...object.lines],
        value: `lots_dynamic_has(${box(object.value, expression.object.type)}, ${box(key.value, expression.key.type)})`,
        type: expression.type,
      };
    }
    case "dynamic-call":
      return context.emitDynamicCall(expression, level);
    case "type-test": {
      const value = context.emitExpression(expression.value, level);
      return {
        lines: value.lines,
        value: `lots_value_is_array(${box(value.value, expression.value.type)})`,
        type: expression.type,
      };
    }
    case "json": {
      const value = context.emitExpression(expression.value, level);
      const result = context.managedTemp(
        level,
        `lots_json_${expression.operation}(${box(value.value, expression.value.type)})`,
        value.lines,
      );
      return {
        lines: result.lines,
        value: result.name,
        type: expression.type,
      };
    }
  }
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
