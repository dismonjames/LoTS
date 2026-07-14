#include "lots_runtime.h"

#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "lots_gc.h"
#include "lots_object.h"
#include "lots_string.h"

LotsRuntimeState lots_runtime_state;

static bool lots_env_enabled(const char *name) {
  const char *value = getenv(name);
  return value != NULL && strcmp(value, "0") != 0 && value[0] != '\0';
}
void lots_runtime_init(void) {
  memset(&lots_runtime_state, 0, sizeof(lots_runtime_state));
  lots_runtime_state.threshold = 64U * 1024U;
  lots_runtime_state.gc_stress = lots_env_enabled("LOTS_GC_STRESS");
  lots_runtime_state.gc_stats = lots_env_enabled("LOTS_GC_STATS");
  lots_runtime_state.exception_value = lots_value_undefined();
}

void lots_runtime_shutdown(void) {
  lots_root_restore(0U);
  lots_runtime_state.has_exception = false;
  lots_gc_collect();
  while (lots_runtime_state.objects != NULL) {
    LotsHeapObject *object = lots_runtime_state.objects;
    lots_runtime_state.objects = object->next;
    lots_runtime_state.live_bytes -= object->size;
    lots_runtime_state.total_freed += object->size;
    lots_heap_destroy(object);
  }
  if (lots_runtime_state.gc_stats) {
    fprintf(stderr,
            "LoTS GC: collections=%zu allocated=%zu live=%zu freed=%zu threshold=%zu\n",
            lots_runtime_state.collections, lots_runtime_state.total_allocated,
            lots_runtime_state.live_bytes, lots_runtime_state.total_freed,
            lots_runtime_state.threshold);
  }
  free(lots_runtime_state.roots);
  lots_runtime_state.roots = NULL;
  lots_runtime_state.root_capacity = 0U;
}

size_t lots_root_depth(void) { return lots_runtime_state.root_count; }

void lots_root_push(LotsValue *slot) {
  if (lots_runtime_state.root_count == lots_runtime_state.root_capacity) {
    size_t next = lots_runtime_state.root_capacity == 0U ? 32U : lots_runtime_state.root_capacity * 2U;
    if (next < lots_runtime_state.root_capacity || next > SIZE_MAX / sizeof(*lots_runtime_state.roots)) {
      fputs("LoTS runtime fatal: root stack overflow\n", stderr);
      exit(4);
    }
    LotsValue **roots = realloc(lots_runtime_state.roots, next * sizeof(*roots));
    if (roots == NULL) {
      fputs("LoTS runtime fatal: root stack allocation failed\n", stderr);
      exit(4);
    }
    lots_runtime_state.roots = roots;
    lots_runtime_state.root_capacity = next;
  }
  lots_runtime_state.roots[lots_runtime_state.root_count++] = slot;
}

void lots_root_restore(size_t depth) {
  if (depth > lots_runtime_state.root_count) {
    fputs("LoTS runtime fatal: invalid root stack restore\n", stderr);
    exit(4);
  }
  lots_runtime_state.root_count = depth;
}

LotsValue lots_value_undefined(void) {
  LotsValue value = {.tag = LOTS_VALUE_UNDEFINED, .as.number = 0.0};
  return value;
}

LotsValue lots_value_null(void) {
  LotsValue value = {.tag = LOTS_VALUE_NULL, .as.number = 0.0};
  return value;
}

LotsValue lots_value_number(double number) {
  LotsValue value = {.tag = LOTS_VALUE_NUMBER, .as.number = number};
  return value;
}

LotsValue lots_value_boolean(bool boolean) {
  LotsValue value = {.tag = LOTS_VALUE_BOOLEAN, .as.boolean = boolean};
  return value;
}

LotsValue lots_value_heap(LotsHeapObject *heap) {
  LotsValue value = {.tag = LOTS_VALUE_HEAP, .as.heap = heap};
  return value;
}

bool lots_value_is_undefined(LotsValue value) { return value.tag == LOTS_VALUE_UNDEFINED; }
bool lots_value_is_null(LotsValue value) { return value.tag == LOTS_VALUE_NULL; }
bool lots_value_is_number(LotsValue value) { return value.tag == LOTS_VALUE_NUMBER; }
bool lots_value_is_boolean(LotsValue value) { return value.tag == LOTS_VALUE_BOOLEAN; }
bool lots_value_is_heap(LotsValue value) {
  return value.tag == LOTS_VALUE_HEAP && value.as.heap != NULL;
}

double lots_value_as_number(LotsValue value) {
  if (value.tag != LOTS_VALUE_NUMBER) {
    fputs("LoTS runtime fatal: expected number\n", stderr);
    exit(4);
  }
  return value.as.number;
}

bool lots_value_as_boolean(LotsValue value) {
  if (value.tag != LOTS_VALUE_BOOLEAN) {
    fputs("LoTS runtime fatal: expected boolean\n", stderr);
    exit(4);
  }
  return value.as.boolean;
}

bool lots_value_strict_equal(LotsValue left, LotsValue right) {
  if (left.tag != right.tag) return false;
  switch (left.tag) {
    case LOTS_VALUE_UNDEFINED:
    case LOTS_VALUE_NULL:
      return true;
    case LOTS_VALUE_NUMBER:
      return left.as.number == right.as.number;
    case LOTS_VALUE_BOOLEAN:
      return left.as.boolean == right.as.boolean;
    case LOTS_VALUE_HEAP:
      if (left.as.heap != NULL && right.as.heap != NULL &&
          left.as.heap->kind == LOTS_HEAP_STRING && right.as.heap->kind == LOTS_HEAP_STRING) {
        return lots_string_equal(left, right);
      }
      return left.as.heap == right.as.heap;
  }
  return false;
}

void lots_log_value(LotsValue value) {
  switch (value.tag) {
    case LOTS_VALUE_UNDEFINED:
      puts("undefined");
      break;
    case LOTS_VALUE_NULL:
      puts("null");
      break;
    case LOTS_VALUE_NUMBER:
      if (isnan(value.as.number)) puts("NaN");
      else if (isinf(value.as.number)) puts(signbit(value.as.number) ? "-Infinity" : "Infinity");
      else printf("%.15g\n", value.as.number);
      break;
    case LOTS_VALUE_BOOLEAN:
      puts(value.as.boolean ? "true" : "false");
      break;
    case LOTS_VALUE_HEAP:
      if (value.as.heap == NULL) puts("null");
      else if (value.as.heap->kind == LOTS_HEAP_STRING) lots_string_print(value);
      else if (value.as.heap->kind == LOTS_HEAP_ERROR) lots_string_print(((LotsError *)value.as.heap)->message);
      else if (value.as.heap->kind == LOTS_HEAP_ARRAY) puts("[object Array]");
      else if (value.as.heap->kind == LOTS_HEAP_CLOSURE) puts("[Function]");
      else puts("[object Object]");
      break;
  }
}
