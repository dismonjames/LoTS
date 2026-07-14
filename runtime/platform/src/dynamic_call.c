#include "lots_dynamic.h"

#include "lots_closure.h"
#include "lots_type_error.h"

LotsValue lots_dynamic_call(LotsValue callee, size_t argc, const LotsValue *arguments) {
  if (callee.tag != LOTS_VALUE_HEAP || callee.as.heap == NULL ||
      callee.as.heap->kind != LOTS_HEAP_CLOSURE)
    lots_throw_type_error("value is not callable");
  return lots_closure_call(callee, argc, arguments);
}
