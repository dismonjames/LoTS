#ifndef LOTS_RUNTIME_H
#define LOTS_RUNTIME_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef enum LotsValueTag {
  LOTS_VALUE_UNDEFINED,
  LOTS_VALUE_NULL,
  LOTS_VALUE_NUMBER,
  LOTS_VALUE_BOOLEAN,
  LOTS_VALUE_HEAP
} LotsValueTag;

typedef enum LotsHeapKind {
  LOTS_HEAP_STRING,
  LOTS_HEAP_ARRAY,
  LOTS_HEAP_OBJECT,
  LOTS_HEAP_CLOSURE,
  LOTS_HEAP_ENVIRONMENT,
  LOTS_HEAP_CELL,
  LOTS_HEAP_ERROR
} LotsHeapKind;

typedef struct LotsHeapObject LotsHeapObject;
struct LotsHeapObject {
  LotsHeapKind kind;
  uint8_t marked;
  size_t size;
  LotsHeapObject *next;
};

typedef struct LotsValue {
  LotsValueTag tag;
  union {
    double number;
    bool boolean;
    LotsHeapObject *heap;
  } as;
} LotsValue;

typedef struct LotsRuntimeState {
  LotsHeapObject *objects;
  LotsValue **roots;
  size_t root_count;
  size_t root_capacity;
  size_t live_bytes;
  size_t threshold;
  size_t collections;
  size_t total_allocated;
  size_t total_freed;
  bool gc_stress;
  bool gc_stats;
  struct LotsExceptionFrame *exception_top;
  LotsValue exception_value;
  bool has_exception;
} LotsRuntimeState;

extern LotsRuntimeState lots_runtime_state;

void lots_runtime_init(void);
void lots_runtime_shutdown(void);
LotsHeapObject *lots_heap_allocate(LotsHeapKind kind, size_t size);
void lots_heap_destroy(LotsHeapObject *object);

size_t lots_root_depth(void);
void lots_root_push(LotsValue *slot);
void lots_root_restore(size_t depth);

LotsValue lots_value_undefined(void);
LotsValue lots_value_null(void);
LotsValue lots_value_number(double value);
LotsValue lots_value_boolean(bool value);
LotsValue lots_value_heap(LotsHeapObject *value);
bool lots_value_is_undefined(LotsValue value);
bool lots_value_is_null(LotsValue value);
bool lots_value_is_number(LotsValue value);
bool lots_value_is_boolean(LotsValue value);
bool lots_value_is_heap(LotsValue value);
double lots_value_as_number(LotsValue value);
bool lots_value_as_boolean(LotsValue value);
bool lots_value_strict_equal(LotsValue left, LotsValue right);
void lots_log_value(LotsValue value);

#endif
