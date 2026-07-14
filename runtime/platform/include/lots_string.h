#ifndef LOTS_STRING_H
#define LOTS_STRING_H

#include "lots_runtime.h"

typedef struct LotsString {
  LotsHeapObject header;
  size_t length;
  uint16_t *data;
} LotsString;

LotsValue lots_string_new(const uint16_t *data, size_t length);
LotsValue lots_string_from_ascii(const char *text);
LotsValue lots_string_concat(LotsValue left, LotsValue right);
bool lots_string_equal(LotsValue left, LotsValue right);
bool lots_string_equal_ascii(LotsValue value, const char *text);
double lots_string_length(LotsValue value);
void lots_string_print(LotsValue value);

#endif
