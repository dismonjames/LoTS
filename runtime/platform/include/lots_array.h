#ifndef LOTS_ARRAY_H
#define LOTS_ARRAY_H

#include "lots_runtime.h"

typedef struct LotsArray {
  LotsHeapObject header;
  size_t length;
  size_t capacity;
  LotsValue *elements;
} LotsArray;

LotsValue lots_array_new(size_t length, const LotsValue *elements);
LotsValue lots_array_get(LotsValue array, double index);
void lots_array_set(LotsValue array, double index, LotsValue value);
double lots_array_push(LotsValue array, LotsValue value);
double lots_array_length(LotsValue array);

#endif
