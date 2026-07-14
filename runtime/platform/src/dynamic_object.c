#include "lots_dynamic.h"

#include <stdlib.h>
#include <string.h>

#include "lots_array.h"
#include "lots_object.h"
#include "lots_string.h"
#include "lots_type_error.h"

static LotsObject *lots_dynamic_object(LotsValue value) {
  if (value.tag == LOTS_VALUE_NULL) lots_throw_type_error("cannot access property of null");
  if (value.tag == LOTS_VALUE_UNDEFINED)
    lots_throw_type_error("cannot access property of undefined");
  if (value.tag != LOTS_VALUE_HEAP || value.as.heap == NULL ||
      value.as.heap->kind != LOTS_HEAP_OBJECT)
    lots_throw_type_error("property access requires an object");
  return (LotsObject *)value.as.heap;
}

static void lots_require_key(LotsValue key) {
  if (key.tag != LOTS_VALUE_HEAP || key.as.heap == NULL || key.as.heap->kind != LOTS_HEAP_STRING)
    lots_throw_type_error("dynamic property keys must be strings");
}

static size_t lots_fixed_slot(LotsObject *object, LotsValue key) {
  for (size_t i = 0U; i < object->shape->slot_count; ++i)
    if (lots_string_equal_ascii(key, object->shape->names[i])) return i;
  return SIZE_MAX;
}

static size_t lots_dynamic_slot(LotsObject *object, LotsValue key) {
  for (size_t i = 0U; i < object->dynamic_count; ++i)
    if (lots_string_equal(key, object->dynamic_keys[i])) return i;
  return SIZE_MAX;
}

LotsValue lots_dynamic_get(LotsValue value, LotsValue key) {
  if (value.tag == LOTS_VALUE_HEAP && value.as.heap != NULL &&
      value.as.heap->kind == LOTS_HEAP_ARRAY) {
    if (key.tag == LOTS_VALUE_NUMBER) return lots_array_get(value, key.as.number);
    if (key.tag == LOTS_VALUE_HEAP && key.as.heap != NULL &&
        key.as.heap->kind == LOTS_HEAP_STRING && lots_string_equal_ascii(key, "length"))
      return lots_value_number(lots_array_length(value));
    lots_throw_type_error("array property key must be a numeric index");
  }
  lots_require_key(key);
  if (value.tag == LOTS_VALUE_HEAP && value.as.heap != NULL &&
      value.as.heap->kind == LOTS_HEAP_ERROR && lots_string_equal_ascii(key, "message"))
    return lots_error_message(value);
  LotsObject *object = lots_dynamic_object(value);
  size_t fixed = lots_fixed_slot(object, key);
  if (fixed != SIZE_MAX) return object->present[fixed] ? object->slots[fixed] : lots_value_undefined();
  size_t dynamic = lots_dynamic_slot(object, key);
  return dynamic == SIZE_MAX ? lots_value_undefined() : object->dynamic_values[dynamic];
}

static void lots_object_grow(LotsObject *object) {
  size_t next = object->dynamic_capacity == 0U ? 4U : object->dynamic_capacity * 2U;
  if (next < object->dynamic_capacity || next > SIZE_MAX / sizeof(LotsValue))
    lots_throw_type_error("dynamic object capacity overflow");
  LotsValue *keys = malloc(next * sizeof(*keys));
  LotsValue *values = malloc(next * sizeof(*values));
  if (keys == NULL || values == NULL) {
    free(keys);
    free(values);
    lots_throw_type_error("dynamic object allocation failed");
  }
  if (object->dynamic_count > 0U) {
    memcpy(keys, object->dynamic_keys, object->dynamic_count * sizeof(*keys));
    memcpy(values, object->dynamic_values, object->dynamic_count * sizeof(*values));
  }
  free(object->dynamic_keys);
  free(object->dynamic_values);
  size_t extra = (next - object->dynamic_capacity) * 2U * sizeof(LotsValue);
  object->dynamic_keys = keys;
  object->dynamic_values = values;
  object->dynamic_capacity = next;
  object->header.size += extra;
  lots_runtime_state.live_bytes += extra;
  lots_runtime_state.total_allocated += extra;
}

LotsValue lots_dynamic_set(LotsValue value, LotsValue key, LotsValue element) {
  if (value.tag == LOTS_VALUE_HEAP && value.as.heap != NULL &&
      value.as.heap->kind == LOTS_HEAP_ARRAY) {
    if (key.tag != LOTS_VALUE_NUMBER)
      lots_throw_type_error("array property key must be a numeric index");
    lots_array_set(value, key.as.number, element);
    return element;
  }
  lots_require_key(key);
  LotsObject *object = lots_dynamic_object(value);
  size_t fixed = lots_fixed_slot(object, key);
  if (fixed != SIZE_MAX) {
    object->slots[fixed] = element;
    object->present[fixed] = true;
    return element;
  }
  size_t dynamic = lots_dynamic_slot(object, key);
  if (dynamic != SIZE_MAX) {
    object->dynamic_values[dynamic] = element;
    return element;
  }
  if (object->dynamic_count == object->dynamic_capacity) lots_object_grow(object);
  object->dynamic_keys[object->dynamic_count] = key;
  object->dynamic_values[object->dynamic_count++] = element;
  object->dictionary_mode = true;
  return element;
}

bool lots_dynamic_delete(LotsValue value, LotsValue key) {
  lots_require_key(key);
  LotsObject *object = lots_dynamic_object(value);
  size_t fixed = lots_fixed_slot(object, key);
  if (fixed != SIZE_MAX) {
    object->slots[fixed] = lots_value_undefined();
    object->present[fixed] = false;
    object->dictionary_mode = true;
    return true;
  }
  size_t dynamic = lots_dynamic_slot(object, key);
  if (dynamic == SIZE_MAX) return true;
  for (size_t i = dynamic + 1U; i < object->dynamic_count; ++i) {
    object->dynamic_keys[i - 1U] = object->dynamic_keys[i];
    object->dynamic_values[i - 1U] = object->dynamic_values[i];
  }
  --object->dynamic_count;
  object->dynamic_keys[object->dynamic_count] = lots_value_undefined();
  object->dynamic_values[object->dynamic_count] = lots_value_undefined();
  return true;
}

bool lots_dynamic_has(LotsValue value, LotsValue key) {
  lots_require_key(key);
  LotsObject *object = lots_dynamic_object(value);
  size_t fixed = lots_fixed_slot(object, key);
  if (fixed != SIZE_MAX) return object->present[fixed];
  return lots_dynamic_slot(object, key) != SIZE_MAX;
}
