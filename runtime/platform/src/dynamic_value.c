#include "lots_dynamic.h"

#include <math.h>
#include <string.h>

#include "lots_array.h"
#include "lots_string.h"
#include "lots_type_error.h"

bool lots_value_truthy(LotsValue value) {
  switch (value.tag) {
    case LOTS_VALUE_UNDEFINED:
    case LOTS_VALUE_NULL:
      return false;
    case LOTS_VALUE_BOOLEAN:
      return value.as.boolean;
    case LOTS_VALUE_NUMBER:
      return value.as.number != 0.0 && !isnan(value.as.number);
    case LOTS_VALUE_HEAP:
      if (value.as.heap != NULL && value.as.heap->kind == LOTS_HEAP_STRING)
        return lots_string_length(value) != 0.0;
      return true;
  }
  return false;
}

LotsValue lots_value_typeof(LotsValue value) {
  const char *name = "undefined";
  if (value.tag == LOTS_VALUE_BOOLEAN) name = "boolean";
  else if (value.tag == LOTS_VALUE_NUMBER) name = "number";
  else if (value.tag == LOTS_VALUE_NULL) name = "object";
  else if (value.tag == LOTS_VALUE_HEAP && value.as.heap != NULL) {
    name = value.as.heap->kind == LOTS_HEAP_STRING
               ? "string"
               : value.as.heap->kind == LOTS_HEAP_CLOSURE ? "function" : "object";
  }
  return lots_string_from_ascii(name);
}

double lots_value_require_number(LotsValue value) {
  if (value.tag != LOTS_VALUE_NUMBER) lots_throw_type_error("expected a number");
  return value.as.number;
}

bool lots_value_require_boolean(LotsValue value) {
  if (value.tag != LOTS_VALUE_BOOLEAN) lots_throw_type_error("expected a boolean");
  return value.as.boolean;
}

bool lots_value_is_array(LotsValue value) {
  return value.tag == LOTS_VALUE_HEAP && value.as.heap != NULL &&
         value.as.heap->kind == LOTS_HEAP_ARRAY;
}
