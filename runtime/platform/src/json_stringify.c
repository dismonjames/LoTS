#include "lots_json.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "lots_array.h"
#include "lots_object.h"
#include "lots_string.h"
#include "lots_type_error.h"

typedef struct LotsJsonBuffer {
  uint16_t *data;
  size_t length;
  size_t capacity;
  LotsHeapObject **ancestors;
  size_t depth;
  size_t ancestor_capacity;
} LotsJsonBuffer;

static void lots_json_reserve(LotsJsonBuffer *buffer, size_t extra) {
  if (extra > SIZE_MAX - buffer->length) lots_throw_type_error("JSON output size overflow");
  size_t needed = buffer->length + extra;
  if (needed <= buffer->capacity) return;
  size_t next = buffer->capacity == 0U ? 64U : buffer->capacity;
  while (next < needed) {
    if (next > SIZE_MAX / 2U) lots_throw_type_error("JSON output size overflow");
    next *= 2U;
  }
  if (next > SIZE_MAX / sizeof(*buffer->data)) lots_throw_type_error("JSON output size overflow");
  uint16_t *data = realloc(buffer->data, next * sizeof(*data));
  if (data == NULL) lots_throw_type_error("JSON output allocation failed");
  buffer->data = data;
  buffer->capacity = next;
}

static void lots_json_unit(LotsJsonBuffer *buffer, uint16_t unit) {
  lots_json_reserve(buffer, 1U);
  buffer->data[buffer->length++] = unit;
}

static void lots_json_ascii(LotsJsonBuffer *buffer, const char *text) {
  size_t length = strlen(text);
  lots_json_reserve(buffer, length);
  for (size_t i = 0U; i < length; ++i) buffer->data[buffer->length++] = (uint8_t)text[i];
}

static void lots_json_quoted_units(LotsJsonBuffer *buffer, const uint16_t *data, size_t length) {
  static const char hex[] = "0123456789abcdef";
  lots_json_unit(buffer, '"');
  for (size_t i = 0U; i < length; ++i) {
    uint16_t unit = data[i];
    if (unit == '"' || unit == '\\') {
      lots_json_unit(buffer, '\\');
      lots_json_unit(buffer, unit);
    } else if (unit == '\b') lots_json_ascii(buffer, "\\b");
    else if (unit == '\f') lots_json_ascii(buffer, "\\f");
    else if (unit == '\n') lots_json_ascii(buffer, "\\n");
    else if (unit == '\r') lots_json_ascii(buffer, "\\r");
    else if (unit == '\t') lots_json_ascii(buffer, "\\t");
    else if (unit < 0x20U) {
      lots_json_ascii(buffer, "\\u");
      lots_json_unit(buffer, (uint16_t)hex[(unit >> 12U) & 0xFU]);
      lots_json_unit(buffer, (uint16_t)hex[(unit >> 8U) & 0xFU]);
      lots_json_unit(buffer, (uint16_t)hex[(unit >> 4U) & 0xFU]);
      lots_json_unit(buffer, (uint16_t)hex[unit & 0xFU]);
    } else lots_json_unit(buffer, unit);
  }
  lots_json_unit(buffer, '"');
}

static void lots_json_quoted_ascii(LotsJsonBuffer *buffer, const char *text) {
  size_t length = strlen(text);
  uint16_t *units = length == 0U ? NULL : malloc(length * sizeof(*units));
  if (length > 0U && units == NULL) lots_throw_type_error("JSON key allocation failed");
  for (size_t i = 0U; i < length; ++i) units[i] = (uint8_t)text[i];
  lots_json_quoted_units(buffer, units, length);
  free(units);
}

static void lots_json_enter(LotsJsonBuffer *buffer, LotsHeapObject *object) {
  for (size_t i = 0U; i < buffer->depth; ++i)
    if (buffer->ancestors[i] == object) lots_throw_type_error("cyclic value in JSON.stringify");
  if (buffer->depth == 256U) lots_throw_type_error("JSON nesting limit exceeded");
  if (buffer->depth == buffer->ancestor_capacity) {
    size_t next = buffer->ancestor_capacity == 0U ? 16U : buffer->ancestor_capacity * 2U;
    LotsHeapObject **items = realloc(buffer->ancestors, next * sizeof(*items));
    if (items == NULL) lots_throw_type_error("JSON traversal allocation failed");
    buffer->ancestors = items;
    buffer->ancestor_capacity = next;
  }
  buffer->ancestors[buffer->depth++] = object;
}

static void lots_json_write(LotsJsonBuffer *buffer, LotsValue value, bool array_element);

static void lots_json_array(LotsJsonBuffer *buffer, LotsArray *array) {
  lots_json_enter(buffer, &array->header);
  lots_json_unit(buffer, '[');
  for (size_t i = 0U; i < array->length; ++i) {
    if (i > 0U) lots_json_unit(buffer, ',');
    lots_json_write(buffer, array->elements[i], true);
  }
  lots_json_unit(buffer, ']');
  --buffer->depth;
}

static void lots_json_property_prefix(LotsJsonBuffer *buffer, bool *first) {
  if (!*first) lots_json_unit(buffer, ',');
  *first = false;
}

static void lots_json_object(LotsJsonBuffer *buffer, LotsObject *object) {
  lots_json_enter(buffer, &object->header);
  lots_json_unit(buffer, '{');
  bool first = true;
  for (size_t i = 0U; i < object->shape->slot_count; ++i) {
    if (!object->present[i] || object->slots[i].tag == LOTS_VALUE_UNDEFINED) continue;
    lots_json_property_prefix(buffer, &first);
    lots_json_quoted_ascii(buffer, object->shape->names[i]);
    lots_json_unit(buffer, ':');
    lots_json_write(buffer, object->slots[i], false);
  }
  for (size_t i = 0U; i < object->dynamic_count; ++i) {
    if (object->dynamic_values[i].tag == LOTS_VALUE_UNDEFINED) continue;
    lots_json_property_prefix(buffer, &first);
    LotsString *key = (LotsString *)object->dynamic_keys[i].as.heap;
    lots_json_quoted_units(buffer, key->data, key->length);
    lots_json_unit(buffer, ':');
    lots_json_write(buffer, object->dynamic_values[i], false);
  }
  lots_json_unit(buffer, '}');
  --buffer->depth;
}

static void lots_json_write(LotsJsonBuffer *buffer, LotsValue value, bool array_element) {
  char number[64];
  if (value.tag == LOTS_VALUE_UNDEFINED) {
    if (array_element) lots_json_ascii(buffer, "null");
    return;
  }
  if (value.tag == LOTS_VALUE_NULL) lots_json_ascii(buffer, "null");
  else if (value.tag == LOTS_VALUE_BOOLEAN) lots_json_ascii(buffer, value.as.boolean ? "true" : "false");
  else if (value.tag == LOTS_VALUE_NUMBER) {
    if (!isfinite(value.as.number)) lots_json_ascii(buffer, "null");
    else if (value.as.number == 0.0) lots_json_unit(buffer, '0');
    else {
      (void)snprintf(number, sizeof(number), "%.15g", value.as.number);
      lots_json_ascii(buffer, number);
    }
  } else if (value.tag == LOTS_VALUE_HEAP && value.as.heap != NULL) {
    if (value.as.heap->kind == LOTS_HEAP_STRING) {
      LotsString *string = (LotsString *)value.as.heap;
      lots_json_quoted_units(buffer, string->data, string->length);
    } else if (value.as.heap->kind == LOTS_HEAP_ARRAY)
      lots_json_array(buffer, (LotsArray *)value.as.heap);
    else if (value.as.heap->kind == LOTS_HEAP_OBJECT)
      lots_json_object(buffer, (LotsObject *)value.as.heap);
    else lots_throw_type_error("unsupported value in JSON.stringify");
  } else lots_throw_type_error("invalid value in JSON.stringify");
}

LotsValue lots_json_stringify(LotsValue value) {
  if (value.tag == LOTS_VALUE_UNDEFINED) return lots_value_undefined();
  lots_root_push(&value);
  LotsJsonBuffer buffer = {0};
  lots_json_write(&buffer, value, false);
  LotsValue result = lots_string_new(buffer.data, buffer.length);
  free(buffer.data);
  free(buffer.ancestors);
  lots_root_restore(lots_root_depth() - 1U);
  return result;
}
