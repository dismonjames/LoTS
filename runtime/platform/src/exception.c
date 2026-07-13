#include "lots_exception.h"

#include <stdio.h>
#include <stdlib.h>

#include "lots_object.h"
#include "lots_string.h"

void lots_exception_push(LotsExceptionFrame *frame) {
  frame->previous = lots_runtime_state.exception_top;
  frame->root_depth = lots_root_depth();
  lots_runtime_state.exception_top = frame;
}

void lots_exception_pop(LotsExceptionFrame *frame) {
  if (lots_runtime_state.exception_top != frame) {
    fputs("LoTS runtime fatal: stale exception frame\n", stderr);
    exit(4);
  }
  lots_runtime_state.exception_top = frame->previous;
}

LotsValue lots_exception_current(void) {
  LotsValue value = lots_runtime_state.exception_value;
  lots_runtime_state.has_exception = false;
  return value;
}

_Noreturn void lots_throw(LotsValue value) {
  lots_runtime_state.exception_value = value;
  lots_runtime_state.has_exception = true;
  LotsExceptionFrame *frame = lots_runtime_state.exception_top;
  if (frame == NULL) {
    fputs("Uncaught LoTS exception: ", stderr);
    if (value.tag == LOTS_VALUE_HEAP && value.as.heap != NULL && value.as.heap->kind == LOTS_HEAP_STRING) {
      LotsString *string = (LotsString *)value.as.heap;
      for (size_t i = 0U; i < string->length; ++i) {
        uint16_t unit = string->data[i];
        fputc(unit < 128U ? (int)unit : '?', stderr);
      }
      fputc('\n', stderr);
    } else {
      fputs("value\n", stderr);
    }
    lots_runtime_shutdown();
    exit(1);
  }
  lots_root_restore(frame->root_depth);
  longjmp(frame->buffer, 1);
}

_Noreturn void lots_throw_range_error(const char *message) {
  LotsValue text = lots_string_from_ascii(message);
  lots_root_push(&text);
  LotsValue error = lots_error_new(text);
  lots_root_restore(lots_root_depth() - 1U);
  lots_throw(error);
}
