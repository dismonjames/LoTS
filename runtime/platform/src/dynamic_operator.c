#include "lots_dynamic.h"

#include <math.h>
#include <stdio.h>
#include <string.h>

#include "lots_string.h"
#include "lots_type_error.h"

static LotsValue lots_primitive_string(LotsValue value) {
  char buffer[64];
  if (value.tag == LOTS_VALUE_HEAP && value.as.heap != NULL &&
      value.as.heap->kind == LOTS_HEAP_STRING) return value;
  if (value.tag == LOTS_VALUE_UNDEFINED) return lots_string_from_ascii("undefined");
  if (value.tag == LOTS_VALUE_NULL) return lots_string_from_ascii("null");
  if (value.tag == LOTS_VALUE_BOOLEAN)
    return lots_string_from_ascii(value.as.boolean ? "true" : "false");
  if (value.tag == LOTS_VALUE_NUMBER) {
    if (isnan(value.as.number)) return lots_string_from_ascii("NaN");
    if (isinf(value.as.number))
      return lots_string_from_ascii(signbit(value.as.number) ? "-Infinity" : "Infinity");
    (void)snprintf(buffer, sizeof(buffer), "%.15g", value.as.number);
    return lots_string_from_ascii(buffer);
  }
  lots_throw_type_error("object-to-string coercion is not supported");
}

LotsValue lots_value_unary(const char *operator_name, LotsValue value) {
  if (strcmp(operator_name, "!") == 0) return lots_value_boolean(!lots_value_truthy(value));
  double number = lots_value_require_number(value);
  if (strcmp(operator_name, "+") == 0) return lots_value_number(number);
  if (strcmp(operator_name, "-") == 0) return lots_value_number(-number);
  lots_throw_type_error("unsupported dynamic unary operation");
}

static int lots_string_compare(LotsValue left, LotsValue right) {
  LotsString *a = (LotsString *)left.as.heap;
  LotsString *b = (LotsString *)right.as.heap;
  size_t count = a->length < b->length ? a->length : b->length;
  for (size_t i = 0U; i < count; ++i) {
    if (a->data[i] < b->data[i]) return -1;
    if (a->data[i] > b->data[i]) return 1;
  }
  return a->length < b->length ? -1 : a->length > b->length ? 1 : 0;
}

LotsValue lots_value_binary(const char *op, LotsValue left, LotsValue right) {
  if (strcmp(op, "===") == 0 || strcmp(op, "!==") == 0) {
    bool equal = lots_value_strict_equal(left, right);
    return lots_value_boolean(strcmp(op, "!==") == 0 ? !equal : equal);
  }
  if (strcmp(op, "&&") == 0) return lots_value_truthy(left) ? right : left;
  if (strcmp(op, "||") == 0) return lots_value_truthy(left) ? left : right;
  bool left_string = left.tag == LOTS_VALUE_HEAP && left.as.heap != NULL && left.as.heap->kind == LOTS_HEAP_STRING;
  bool right_string = right.tag == LOTS_VALUE_HEAP && right.as.heap != NULL && right.as.heap->kind == LOTS_HEAP_STRING;
  if (strcmp(op, "+") == 0 && (left_string || right_string)) {
    lots_root_push(&left);
    lots_root_push(&right);
    LotsValue a = lots_primitive_string(left);
    lots_root_push(&a);
    LotsValue b = lots_primitive_string(right);
    lots_root_push(&b);
    LotsValue result = lots_string_concat(a, b);
    lots_root_restore(lots_root_depth() - 4U);
    return result;
  }
  if ((strcmp(op, "<") == 0 || strcmp(op, "<=") == 0 || strcmp(op, ">") == 0 ||
       strcmp(op, ">=") == 0) && left_string && right_string) {
    int comparison = lots_string_compare(left, right);
    bool result = strcmp(op, "<") == 0 ? comparison < 0 : strcmp(op, "<=") == 0 ? comparison <= 0
                  : strcmp(op, ">") == 0 ? comparison > 0 : comparison >= 0;
    return lots_value_boolean(result);
  }
  double a = lots_value_require_number(left);
  double b = lots_value_require_number(right);
  if (strcmp(op, "+") == 0) return lots_value_number(a + b);
  if (strcmp(op, "-") == 0) return lots_value_number(a - b);
  if (strcmp(op, "*") == 0) return lots_value_number(a * b);
  if (strcmp(op, "/") == 0) return lots_value_number(a / b);
  if (strcmp(op, "%") == 0) return lots_value_number(fmod(a, b));
  if (strcmp(op, "<") == 0) return lots_value_boolean(a < b);
  if (strcmp(op, "<=") == 0) return lots_value_boolean(a <= b);
  if (strcmp(op, ">") == 0) return lots_value_boolean(a > b);
  if (strcmp(op, ">=") == 0) return lots_value_boolean(a >= b);
  lots_throw_type_error("unsupported dynamic binary operation");
}
