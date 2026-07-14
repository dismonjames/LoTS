#include "lots_string.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static LotsString *lots_as_string(LotsValue value) {
  if (value.tag != LOTS_VALUE_HEAP || value.as.heap == NULL || value.as.heap->kind != LOTS_HEAP_STRING) {
    fputs("LoTS runtime fatal: expected string\n", stderr);
    exit(4);
  }
  return (LotsString *)value.as.heap;
}
LotsValue lots_string_new(const uint16_t *data, size_t length) {
  LotsString *string = (LotsString *)lots_heap_allocate(LOTS_HEAP_STRING, sizeof(LotsString));
  string->length = length;
  if (length > 0U) {
    if (length > SIZE_MAX / sizeof(*string->data)) {
      fputs("LoTS runtime fatal: string size overflow\n", stderr);
      exit(4);
    }
    string->data = malloc(length * sizeof(*string->data));
    if (string->data == NULL) {
      fputs("LoTS runtime fatal: string data allocation failed\n", stderr);
      exit(4);
    }
    memcpy(string->data, data, length * sizeof(*string->data));
    string->header.size += length * sizeof(*string->data);
    lots_runtime_state.live_bytes += length * sizeof(*string->data);
    lots_runtime_state.total_allocated += length * sizeof(*string->data);
  }
  return lots_value_heap(&string->header);
}

LotsValue lots_string_from_ascii(const char *text) {
  size_t length = strlen(text);
  if (length > SIZE_MAX / sizeof(uint16_t)) {
    fputs("LoTS runtime fatal: ASCII string size overflow\n", stderr);
    exit(4);
  }
  uint16_t *data = length == 0U ? NULL : malloc(length * sizeof(*data));
  if (length > 0U && data == NULL) {
    fputs("LoTS runtime fatal: ASCII conversion allocation failed\n", stderr);
    exit(4);
  }
  for (size_t i = 0U; i < length; ++i) data[i] = (uint8_t)text[i];
  LotsValue result = lots_string_new(data, length);
  free(data);
  return result;
}

LotsValue lots_string_concat(LotsValue left, LotsValue right) {
  LotsString *a = lots_as_string(left);
  LotsString *b = lots_as_string(right);
  if (a->length > SIZE_MAX - b->length) {
    fputs("LoTS runtime fatal: string concatenation overflow\n", stderr);
    exit(4);
  }
  size_t length = a->length + b->length;
  if (length > SIZE_MAX / sizeof(uint16_t)) {
    fputs("LoTS runtime fatal: string concatenation size overflow\n", stderr);
    exit(4);
  }
  uint16_t *data = length == 0U ? NULL : malloc(length * sizeof(*data));
  if (length > 0U && data == NULL) {
    fputs("LoTS runtime fatal: string concatenation allocation failed\n", stderr);
    exit(4);
  }
  if (a->length > 0U) memcpy(data, a->data, a->length * sizeof(*data));
  if (b->length > 0U) memcpy(data + a->length, b->data, b->length * sizeof(*data));
  LotsValue result = lots_string_new(data, length);
  free(data);
  return result;
}

bool lots_string_equal(LotsValue left, LotsValue right) {
  LotsString *a = lots_as_string(left);
  LotsString *b = lots_as_string(right);
  return a->length == b->length &&
         (a->length == 0U || memcmp(a->data, b->data, a->length * sizeof(*a->data)) == 0);
}

bool lots_string_equal_ascii(LotsValue value, const char *text) {
  LotsString *string = lots_as_string(value);
  size_t length = strlen(text);
  if (string->length != length) return false;
  for (size_t i = 0U; i < length; ++i)
    if (string->data[i] != (uint8_t)text[i]) return false;
  return true;
}

double lots_string_length(LotsValue value) { return (double)lots_as_string(value)->length; }

static void lots_write_utf8(uint32_t point) {
  unsigned char bytes[4];
  size_t count;
  if (point <= 0x7FU) {
    bytes[0] = (unsigned char)point;
    count = 1U;
  } else if (point <= 0x7FFU) {
    bytes[0] = (unsigned char)(0xC0U | (point >> 6U));
    bytes[1] = (unsigned char)(0x80U | (point & 0x3FU));
    count = 2U;
  } else if (point <= 0xFFFFU) {
    bytes[0] = (unsigned char)(0xE0U | (point >> 12U));
    bytes[1] = (unsigned char)(0x80U | ((point >> 6U) & 0x3FU));
    bytes[2] = (unsigned char)(0x80U | (point & 0x3FU));
    count = 3U;
  } else {
    bytes[0] = (unsigned char)(0xF0U | (point >> 18U));
    bytes[1] = (unsigned char)(0x80U | ((point >> 12U) & 0x3FU));
    bytes[2] = (unsigned char)(0x80U | ((point >> 6U) & 0x3FU));
    bytes[3] = (unsigned char)(0x80U | (point & 0x3FU));
    count = 4U;
  }
  (void)fwrite(bytes, 1U, count, stdout);
}

void lots_string_print(LotsValue value) {
  LotsString *string = lots_as_string(value);
  for (size_t i = 0U; i < string->length; ++i) {
    uint32_t point = string->data[i];
    if (point >= 0xD800U && point <= 0xDBFFU && i + 1U < string->length &&
        string->data[i + 1U] >= 0xDC00U && string->data[i + 1U] <= 0xDFFFU) {
      point = 0x10000U + ((point - 0xD800U) << 10U) + (string->data[++i] - 0xDC00U);
    } else if (point >= 0xD800U && point <= 0xDFFFU) {
      point = 0xFFFDU;
    }
    lots_write_utf8(point);
  }
  (void)fputc('\n', stdout);
}
