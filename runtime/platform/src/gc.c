#include "lots_gc.h"

#include <stdio.h>
#include <stdlib.h>

#include "lots_array.h"
#include "lots_closure.h"
#include "lots_object.h"
#include "lots_string.h"

typedef struct LotsMarkStack {
  LotsHeapObject **items;
  size_t count;
  size_t capacity;
} LotsMarkStack;

static void lots_mark_push(LotsMarkStack *stack, LotsValue value) {
  if (value.tag != LOTS_VALUE_HEAP || value.as.heap == NULL || value.as.heap->marked) return;
  value.as.heap->marked = 1U;
  if (stack->count == stack->capacity) {
    size_t next = stack->capacity == 0U ? 64U : stack->capacity * 2U;
    if (next < stack->capacity || next > SIZE_MAX / sizeof(*stack->items)) {
      fputs("LoTS runtime fatal: GC mark stack overflow\n", stderr);
      exit(4);
    }
    LotsHeapObject **items = realloc(stack->items, next * sizeof(*items));
    if (items == NULL) {
      fputs("LoTS runtime fatal: GC mark stack allocation failed\n", stderr);
      exit(4);
    }
    stack->items = items;
    stack->capacity = next;
  }
  stack->items[stack->count++] = value.as.heap;
}
static void lots_trace_object(LotsMarkStack *stack, LotsHeapObject *object) {
  switch (object->kind) {
    case LOTS_HEAP_STRING:
      break;
    case LOTS_HEAP_ARRAY: {
      LotsArray *array = (LotsArray *)object;
      for (size_t i = 0U; i < array->length; ++i) lots_mark_push(stack, array->elements[i]);
      break;
    }
    case LOTS_HEAP_OBJECT: {
      LotsObject *managed = (LotsObject *)object;
      for (size_t i = 0U; i < managed->shape->slot_count; ++i)
        if (managed->present[i]) lots_mark_push(stack, managed->slots[i]);
      for (size_t i = 0U; i < managed->dynamic_count; ++i) {
        lots_mark_push(stack, managed->dynamic_keys[i]);
        lots_mark_push(stack, managed->dynamic_values[i]);
      }
      break;
    }
    case LOTS_HEAP_CLOSURE:
      lots_mark_push(stack, ((LotsClosure *)object)->environment);
      break;
    case LOTS_HEAP_ENVIRONMENT: {
      LotsEnvironment *environment = (LotsEnvironment *)object;
      for (size_t i = 0U; i < environment->count; ++i) lots_mark_push(stack, environment->cells[i]);
      break;
    }
    case LOTS_HEAP_CELL:
      lots_mark_push(stack, ((LotsCell *)object)->value);
      break;
    case LOTS_HEAP_ERROR:
      lots_mark_push(stack, ((LotsError *)object)->name);
      lots_mark_push(stack, ((LotsError *)object)->message);
      break;
  }
}

void lots_gc_collect(void) {
  LotsMarkStack stack = {0};
  for (size_t i = 0U; i < lots_runtime_state.root_count; ++i) {
    lots_mark_push(&stack, *lots_runtime_state.roots[i]);
  }
  if (lots_runtime_state.has_exception) lots_mark_push(&stack, lots_runtime_state.exception_value);
  while (stack.count > 0U) lots_trace_object(&stack, stack.items[--stack.count]);
  free(stack.items);

  LotsHeapObject **cursor = &lots_runtime_state.objects;
  while (*cursor != NULL) {
    LotsHeapObject *object = *cursor;
    if (object->marked) {
      object->marked = 0U;
      cursor = &object->next;
    } else {
      *cursor = object->next;
      lots_runtime_state.live_bytes -= object->size;
      lots_runtime_state.total_freed += object->size;
      lots_heap_destroy(object);
    }
  }
  lots_runtime_state.collections += 1U;
  size_t next = lots_runtime_state.live_bytes > SIZE_MAX / 2U
                    ? SIZE_MAX
                    : lots_runtime_state.live_bytes * 2U + 64U * 1024U;
  lots_runtime_state.threshold = next < 64U * 1024U ? 64U * 1024U : next;
}

void lots_gc_mark_value(LotsValue value) {
  LotsMarkStack stack = {0};
  lots_mark_push(&stack, value);
  while (stack.count > 0U) lots_trace_object(&stack, stack.items[--stack.count]);
  free(stack.items);
}

LotsHeapObject *lots_heap_allocate(LotsHeapKind kind, size_t size) {
  if (size < sizeof(LotsHeapObject)) {
    fputs("LoTS runtime fatal: invalid heap allocation size\n", stderr);
    exit(4);
  }
  if (lots_runtime_state.gc_stress || lots_runtime_state.live_bytes > lots_runtime_state.threshold - (size < lots_runtime_state.threshold ? size : 0U)) {
    lots_gc_collect();
  }
  LotsHeapObject *object = calloc(1U, size);
  if (object == NULL) {
    fputs("LoTS runtime fatal: heap allocation failed\n", stderr);
    exit(4);
  }
  object->kind = kind;
  object->size = size;
  object->next = lots_runtime_state.objects;
  lots_runtime_state.objects = object;
  lots_runtime_state.live_bytes += size;
  lots_runtime_state.total_allocated += size;
  return object;
}

void lots_heap_destroy(LotsHeapObject *object) {
  switch (object->kind) {
    case LOTS_HEAP_STRING:
      free(((LotsString *)object)->data);
      break;
    case LOTS_HEAP_ARRAY:
      free(((LotsArray *)object)->elements);
      break;
    case LOTS_HEAP_OBJECT:
      free(((LotsObject *)object)->slots);
      free(((LotsObject *)object)->present);
      free(((LotsObject *)object)->dynamic_keys);
      free(((LotsObject *)object)->dynamic_values);
      break;
    case LOTS_HEAP_ENVIRONMENT:
      free(((LotsEnvironment *)object)->cells);
      break;
    case LOTS_HEAP_CLOSURE:
    case LOTS_HEAP_CELL:
    case LOTS_HEAP_ERROR:
      break;
  }
  free(object);
}
