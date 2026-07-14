import type { LoBlock, LoExpression, LoModule } from "@lots/loir";

export function collectPrimitiveFeatures(module: LoModule): {
  bool: boolean;
  math: boolean;
  stdio: boolean;
} {
  const result = { bool: false, math: false, stdio: false };
  const expression = (value: LoExpression): void => {
    if (value.type.kind === "boolean") result.bool = true;
    if (value.kind === "binary") {
      if (value.operator === "%") result.math = true;
      expression(value.left);
      expression(value.right);
    } else if (value.kind === "unary") expression(value.operand);
    else if (value.kind === "call") value.arguments.forEach(expression);
    else if (value.kind === "indirect-call") {
      expression(value.callee);
      value.arguments.forEach(expression);
    } else if (value.kind === "array") value.elements.forEach(expression);
    else if (value.kind === "object")
      value.properties.forEach((property) => expression(property.value));
    else if (value.kind === "property") expression(value.object);
    else if (value.kind === "index") {
      expression(value.array);
      expression(value.index);
    } else if (value.kind === "length") expression(value.value);
    else if (value.kind === "array-push") {
      expression(value.array);
      expression(value.value);
    }
  };
  const block = (value: LoBlock): void =>
    value.statements.forEach((statement) => {
      switch (statement.kind) {
        case "variable":
          expression(statement.initializer);
          if (statement.variable.type.kind === "boolean") result.bool = true;
          break;
        case "expression":
          expression(statement.expression);
          break;
        case "assignment":
          expression(statement.value);
          break;
        case "property-assignment":
          expression(statement.object);
          expression(statement.value);
          break;
        case "index-assignment":
          expression(statement.array);
          expression(statement.index);
          expression(statement.value);
          break;
        case "console-log":
          result.stdio = true;
          if (statement.value.type.kind === "number") result.math = true;
          expression(statement.value);
          break;
        case "if":
          result.bool = true;
          expression(statement.condition);
          block(statement.thenBlock);
          if (statement.elseBlock) block(statement.elseBlock);
          break;
        case "while":
          result.bool = true;
          expression(statement.condition);
          block(statement.body);
          break;
        case "for":
          result.bool = true;
          if (statement.initializer)
            block({
              kind: "block",
              statements: [statement.initializer],
              span: statement.span,
            });
          if (statement.condition) expression(statement.condition);
          if (statement.incrementor)
            block({
              kind: "block",
              statements: [statement.incrementor],
              span: statement.span,
            });
          block(statement.body);
          break;
        case "return":
          if (statement.value) expression(statement.value);
          break;
        case "throw":
          expression(statement.value);
          break;
        case "try":
          block(statement.tryBlock);
          if (statement.catchBlock) block(statement.catchBlock);
          if (statement.finallyBlock) block(statement.finallyBlock);
          break;
        case "block":
          block(statement);
          break;
      }
    });
  module.functions.forEach((fn) => block(fn.body));
  block(module.entry);
  return result;
}
