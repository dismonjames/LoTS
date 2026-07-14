#include "lots_object.h"

#include <stdio.h>
#include <stdlib.h>

#include "lots_string.h"

static LotsObject *lots_as_object(LotsValue value, const LotsShape *shape) {
  if (value.tag != LOTS_VALUE_HEAP || value.as.heap == NULL || value.as.heap->kind != LOTS_HEAP_OBJECT) {
    fputs("LoTS runtime fatal: expected object\n", stderr);
    exit(4);
  }
  LotsObject *object = (LotsObject *)value.as.heap;
  if (object->shape != shape) {
    fputs("LoTS runtime fatal: object shape mismatch\n", stderr);
    exit(4);
  }
  return object;
}

LotsValue lots_object_new(const LotsShape *shape, const LotsValue *values) {
  LotsObject *object = (LotsObject *)lots_heap_allocate(LOTS_HEAP_OBJECT, sizeof(LotsObject));
  object->shape = shape;
  if (shape->slot_count > SIZE_MAX / sizeof(*object->slots)) {
    fputs("LoTS runtime fatal: object slot size overflow\n", stderr);
    exit(4);
  }
  object->slots = shape->slot_count == 0U ? NULL : malloc(shape->slot_count * sizeof(*object->slots));
  object->present = shape->slot_count == 0U ? NULL : malloc(shape->slot_count * sizeof(*object->present));
  if (shape->slot_count > 0U && (object->slots == NULL || object->present == NULL)) {
    fputs("LoTS runtime fatal: object slot allocation failed\n", stderr);
    exit(4);
  }
  for (size_t i = 0U; i < shape->slot_count; ++i) {
    object->slots[i] = values[i];
    object->present[i] = true;
  }
  size_t bytes = shape->slot_count * (sizeof(*object->slots) + sizeof(*object->present));
  object->header.size += bytes;
  lots_runtime_state.live_bytes += bytes;
  lots_runtime_state.total_allocated += bytes;
  return lots_value_heap(&object->header);
}

LotsValue lots_object_get(LotsValue value, const LotsShape *shape, size_t slot) {
  LotsObject *object = lots_as_object(value, shape);
  if (slot >= shape->slot_count) {
    fputs("LoTS runtime fatal: invalid object slot\n", stderr);
    exit(4);
  }
  return object->slots[slot];
}

void lots_object_set(LotsValue value, const LotsShape *shape, size_t slot, LotsValue element) {
  LotsObject *object = lots_as_object(value, shape);
  if (slot >= shape->slot_count) {
    fputs("LoTS runtime fatal: invalid object slot\n", stderr);
    exit(4);
  }
  object->slots[slot] = element;
}

LotsValue lots_error_new(LotsValue message) {
  return lots_error_named("Error", message);
}

LotsValue lots_error_named(const char *error_name, LotsValue message) {
  lots_root_push(&message);
  LotsValue name = lots_string_from_ascii(error_name);
  lots_root_push(&name);
  LotsError *error = (LotsError *)lots_heap_allocate(LOTS_HEAP_ERROR, sizeof(LotsError));
  error->name = name;
  error->message = message;
  LotsValue result = lots_value_heap(&error->header);
  lots_root_restore(lots_root_depth() - 2U);
  return result;
}

LotsValue lots_error_message(LotsValue value) {
  if (value.tag != LOTS_VALUE_HEAP || value.as.heap == NULL || value.as.heap->kind != LOTS_HEAP_ERROR) {
    fputs("LoTS runtime fatal: expected Error value\n", stderr);
    exit(4);
  }
  return ((LotsError *)value.as.heap)->message;
}
