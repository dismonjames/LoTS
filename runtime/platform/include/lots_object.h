#ifndef LOTS_OBJECT_H
#define LOTS_OBJECT_H

#include "lots_runtime.h"

typedef struct LotsShape {
  size_t id;
  size_t slot_count;
  const char *const *names;
} LotsShape;

typedef struct LotsObject {
  LotsHeapObject header;
  const LotsShape *shape;
  LotsValue *slots;
} LotsObject;

typedef struct LotsError {
  LotsHeapObject header;
  LotsValue name;
  LotsValue message;
} LotsError;

LotsValue lots_object_new(const LotsShape *shape, const LotsValue *values);
LotsValue lots_object_get(LotsValue object, const LotsShape *shape, size_t slot);
void lots_object_set(LotsValue object, const LotsShape *shape, size_t slot, LotsValue value);
LotsValue lots_error_new(LotsValue message);
LotsValue lots_error_message(LotsValue error);

#endif
