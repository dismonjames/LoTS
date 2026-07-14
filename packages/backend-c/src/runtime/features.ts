import type {
  LoBlock,
  LoExpression,
  LoModule,
  LoStatement,
  LoType,
} from "@lots/loir";

import type { RuntimeFeature } from "../emitter.js";

export function collectRuntimeFeatures(
  module: LoModule,
): ReadonlySet<RuntimeFeature> {
  const features = new Set<RuntimeFeature>();
  const type = (value: LoType): void => {
    if (value.kind === "string") features.add("string");
    else if (value.kind === "array") {
      features.add("array");
      features.add("exception");
      type(value.elementType);
    } else if (value.kind === "object") features.add("object");
    else if (value.kind === "function") {
      features.add("closure");
      value.parameters.forEach(type);
      type(value.returnType);
    } else if (
      value.kind === "value" ||
      value.kind === "null" ||
      value.kind === "undefined" ||
      value.kind === "any" ||
      value.kind === "unknown" ||
      value.kind === "union"
    )
      features.add("core");
    if (features.size > 0) features.add("core");
  };
  const expression = (value: LoExpression): void => {
    type(value.type);
    switch (value.kind) {
      case "unary":
        expression(value.operand);
        break;
      case "binary":
        expression(value.left);
        expression(value.right);
        break;
      case "call":
      case "indirect-call":
        value.arguments.forEach(expression);
        if (value.kind === "indirect-call") expression(value.callee);
        break;
      case "array":
        value.elements.forEach(expression);
        break;
      case "object":
        value.properties.forEach((property) => expression(property.value));
        break;
      case "property":
        expression(value.object);
        break;
      case "index":
        expression(value.array);
        expression(value.index);
        break;
      case "length":
        expression(value.value);
        break;
      case "array-push":
        expression(value.array);
        expression(value.value);
        break;
      case "closure":
        features.add("closure");
        break;
      case "new-error":
        features.add("object");
        features.add("exception");
        expression(value.message);
        break;
      case "error-message":
        features.add("object");
        expression(value.error);
        break;
      case "box":
      case "checked-unbox":
      case "truthiness":
        features.add("dynamic");
        expression(value.value);
        break;
      case "dynamic-unary":
        features.add("dynamic");
        expression(value.operand);
        break;
      case "dynamic-binary":
        features.add("dynamic");
        expression(value.left);
        expression(value.right);
        break;
      case "dynamic-property":
      case "dynamic-delete":
        features.add("dynamic-object");
        expression(value.object);
        expression(value.key);
        break;
      case "dynamic-set":
        features.add("dynamic-object");
        expression(value.object);
        expression(value.key);
        expression(value.value);
        break;
      case "dynamic-in":
        features.add("dynamic-object");
        expression(value.key);
        expression(value.object);
        break;
      case "dynamic-call":
        features.add("dynamic-call");
        features.add("closure");
        expression(value.callee);
        value.arguments.forEach(expression);
        break;
      case "type-test":
        features.add("dynamic");
        expression(value.value);
        break;
      case "json":
        features.add("json");
        expression(value.value);
        break;
      default:
        break;
    }
  };
  const statement = (value: LoStatement): void => {
    switch (value.kind) {
      case "variable":
        type(value.variable.type);
        expression(value.initializer);
        if (value.variable.captured) features.add("closure");
        break;
      case "expression":
        expression(value.expression);
        break;
      case "assignment":
        expression(value.value);
        if (value.target.symbol.captured) features.add("closure");
        break;
      case "property-assignment":
        expression(value.object);
        expression(value.value);
        break;
      case "index-assignment":
        expression(value.array);
        expression(value.index);
        expression(value.value);
        break;
      case "console-log":
        expression(value.value);
        break;
      case "if":
        expression(value.condition);
        block(value.thenBlock);
        if (value.elseBlock) block(value.elseBlock);
        break;
      case "while":
        expression(value.condition);
        block(value.body);
        break;
      case "for":
        if (value.initializer) statement(value.initializer);
        if (value.condition) expression(value.condition);
        if (value.incrementor) statement(value.incrementor);
        block(value.body);
        break;
      case "return":
        if (value.value) expression(value.value);
        break;
      case "throw":
        features.add("exception");
        expression(value.value);
        break;
      case "try":
        features.add("exception");
        block(value.tryBlock);
        if (value.catchBlock) block(value.catchBlock);
        if (value.finallyBlock) block(value.finallyBlock);
        break;
      case "block":
        block(value);
        break;
    }
  };
  const block = (value: LoBlock): void => value.statements.forEach(statement);
  for (const shape of module.shapes) {
    features.add("object");
    shape.properties.forEach((property) => type(property.type));
  }
  for (const fn of module.functions) {
    type(fn.returnType);
    fn.parameters.forEach((parameter) => type(parameter.type));
    if (fn.closure || fn.captures.length > 0) features.add("closure");
    block(fn.body);
  }
  block(module.entry);
  if (features.has("exception")) {
    features.add("string");
    features.add("object");
  }
  if (
    features.has("dynamic") ||
    features.has("dynamic-object") ||
    features.has("dynamic-call") ||
    features.has("json")
  ) {
    features.add("string");
    features.add("object");
    features.add("exception");
    features.add("type-error");
  }
  if (features.has("json")) {
    features.add("array");
    features.add("dynamic");
    features.add("dynamic-object");
  }
  if (features.has("dynamic-object")) features.add("array");
  if (features.size > 0) features.add("core");
  return features;
}

export function collectClosureFunctionIds(
  module: LoModule,
): ReadonlySet<string> {
  const ids = new Set<string>();
  const seen = new Set<object>();
  const visit = (value: unknown): void => {
    if (typeof value !== "object" || value === null || seen.has(value)) return;
    seen.add(value);
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const record = value as Record<string, unknown>;
    if (record.kind === "closure" && typeof record.functionId === "string") {
      ids.add(record.functionId);
    }
    Object.values(record).forEach(visit);
  };
  visit(module);
  return ids;
}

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
