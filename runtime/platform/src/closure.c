#include "lots_closure.h"

#include <stdio.h>
#include <stdlib.h>

#include "lots_exception.h"

LotsValue lots_cell_new(LotsValue value) {
  LotsCell *cell = (LotsCell *)lots_heap_allocate(LOTS_HEAP_CELL, sizeof(LotsCell));
  cell->value = value;
  return lots_value_heap(&cell->header);
}
static LotsCell *lots_as_cell(LotsValue value) {
  if (value.tag != LOTS_VALUE_HEAP || value.as.heap == NULL || value.as.heap->kind != LOTS_HEAP_CELL) {
    fputs("LoTS runtime fatal: expected capture cell\n", stderr);
    exit(4);
  }
  return (LotsCell *)value.as.heap;
}

LotsValue lots_cell_get(LotsValue value) { return lots_as_cell(value)->value; }
void lots_cell_set(LotsValue value, LotsValue element) { lots_as_cell(value)->value = element; }

LotsValue lots_closure_new(LotsClosureFunction function, size_t arity, size_t count,
                           const LotsValue *captures) {
  LotsEnvironment *environment =
      (LotsEnvironment *)lots_heap_allocate(LOTS_HEAP_ENVIRONMENT, sizeof(LotsEnvironment));
  environment->count = count;
  if (count > SIZE_MAX / sizeof(*environment->cells)) {
    fputs("LoTS runtime fatal: closure environment size overflow\n", stderr);
    exit(4);
  }
  environment->cells = count == 0U ? NULL : malloc(count * sizeof(*environment->cells));
  if (count > 0U && environment->cells == NULL) {
    fputs("LoTS runtime fatal: closure environment allocation failed\n", stderr);
    exit(4);
  }
  for (size_t i = 0U; i < count; ++i) environment->cells[i] = captures[i];
  size_t bytes = count * sizeof(*environment->cells);
  environment->header.size += bytes;
  lots_runtime_state.live_bytes += bytes;
  lots_runtime_state.total_allocated += bytes;

  LotsValue rooted_environment = lots_value_heap(&environment->header);
  lots_root_push(&rooted_environment);
  LotsClosure *closure = (LotsClosure *)lots_heap_allocate(LOTS_HEAP_CLOSURE, sizeof(LotsClosure));
  closure->function = function;
  closure->arity = arity;
  closure->environment = rooted_environment;
  lots_root_restore(lots_root_depth() - 1U);
  return lots_value_heap(&closure->header);
}

LotsValue lots_environment_get(LotsEnvironment *environment, size_t index) {
  if (environment == NULL || index >= environment->count) {
    fputs("LoTS runtime fatal: invalid closure capture index\n", stderr);
    exit(4);
  }
  return environment->cells[index];
}

LotsValue lots_closure_call(LotsValue value, size_t argc, const LotsValue *arguments) {
  if (value.tag != LOTS_VALUE_HEAP || value.as.heap == NULL || value.as.heap->kind != LOTS_HEAP_CLOSURE) {
    fputs("LoTS runtime fatal: expected closure\n", stderr);
    exit(4);
  }
  LotsClosure *closure = (LotsClosure *)value.as.heap;
  if (closure->arity != argc) lots_throw_range_error("closure arity mismatch");
  LotsEnvironment *environment = closure->environment.tag == LOTS_VALUE_HEAP
                                     ? (LotsEnvironment *)closure->environment.as.heap
                                     : NULL;
  return closure->function(environment, argc, arguments);
}
