#include "lots_array.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "lots_exception.h"

static LotsArray *lots_as_array(LotsValue value) {
  if (value.tag != LOTS_VALUE_HEAP || value.as.heap == NULL || value.as.heap->kind != LOTS_HEAP_ARRAY) {
    fputs("LoTS runtime fatal: expected array\n", stderr);
    exit(4);
  }
  return (LotsArray *)value.as.heap;
}

static size_t lots_array_index(LotsArray *array, double index) {
  if (!isfinite(index) || index < 0.0 || floor(index) != index || index >= (double)array->length) {
    lots_throw_range_error("array index out of bounds");
  }
  return (size_t)index;
}

LotsValue lots_array_new(size_t length, const LotsValue *elements) {
  LotsArray *array = (LotsArray *)lots_heap_allocate(LOTS_HEAP_ARRAY, sizeof(LotsArray));
  array->length = length;
  array->capacity = length < 4U ? 4U : length;
  if (array->capacity > SIZE_MAX / sizeof(*array->elements)) {
    fputs("LoTS runtime fatal: array size overflow\n", stderr);
    exit(4);
  }
  array->elements = calloc(array->capacity, sizeof(*array->elements));
  if (array->elements == NULL) {
    fputs("LoTS runtime fatal: array allocation failed\n", stderr);
    exit(4);
  }
  for (size_t i = 0U; i < length; ++i) array->elements[i] = elements[i];
  size_t bytes = array->capacity * sizeof(*array->elements);
  array->header.size += bytes;
  lots_runtime_state.live_bytes += bytes;
  lots_runtime_state.total_allocated += bytes;
  return lots_value_heap(&array->header);
}

LotsValue lots_array_get(LotsValue value, double index) {
  LotsArray *array = lots_as_array(value);
  return array->elements[lots_array_index(array, index)];
}

void lots_array_set(LotsValue value, double index, LotsValue element) {
  LotsArray *array = lots_as_array(value);
  array->elements[lots_array_index(array, index)] = element;
}

double lots_array_push(LotsValue value, LotsValue element) {
  LotsArray *array = lots_as_array(value);
  if (array->length == array->capacity) {
    size_t next = array->capacity > SIZE_MAX / 2U ? SIZE_MAX : array->capacity * 2U;
    if (next <= array->capacity || next > SIZE_MAX / sizeof(*array->elements)) {
      fputs("LoTS runtime fatal: array capacity overflow\n", stderr);
      exit(4);
    }
    LotsValue *elements = realloc(array->elements, next * sizeof(*elements));
    if (elements == NULL) {
      fputs("LoTS runtime fatal: array growth failed\n", stderr);
      exit(4);
    }
    size_t old_bytes = array->capacity * sizeof(*elements);
    size_t new_bytes = next * sizeof(*elements);
    memset(elements + array->capacity, 0, (next - array->capacity) * sizeof(*elements));
    array->elements = elements;
    array->capacity = next;
    array->header.size += new_bytes - old_bytes;
    lots_runtime_state.live_bytes += new_bytes - old_bytes;
    lots_runtime_state.total_allocated += new_bytes - old_bytes;
  }
  array->elements[array->length++] = element;
  return (double)array->length;
}

double lots_array_length(LotsValue value) { return (double)lots_as_array(value)->length; }
