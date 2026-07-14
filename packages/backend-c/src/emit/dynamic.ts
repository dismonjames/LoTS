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
import { box, checkedUnbox } from "./c-values.js";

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
