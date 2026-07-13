#ifndef LOTS_EXCEPTION_H
#define LOTS_EXCEPTION_H

#include <setjmp.h>
#include "lots_runtime.h"

typedef struct LotsExceptionFrame {
  jmp_buf buffer;
  struct LotsExceptionFrame *previous;
  size_t root_depth;
} LotsExceptionFrame;

void lots_exception_push(LotsExceptionFrame *frame);
void lots_exception_pop(LotsExceptionFrame *frame);
LotsValue lots_exception_current(void);
_Noreturn void lots_throw(LotsValue value);
_Noreturn void lots_throw_range_error(const char *message);

#endif
