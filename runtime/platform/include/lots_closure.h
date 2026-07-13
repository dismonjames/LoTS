#ifndef LOTS_CLOSURE_H
#define LOTS_CLOSURE_H

#include "lots_runtime.h"

typedef struct LotsEnvironment {
  LotsHeapObject header;
  size_t count;
  LotsValue *cells;
} LotsEnvironment;

typedef LotsValue (*LotsClosureFunction)(LotsEnvironment *environment, size_t argc,
                                        const LotsValue *arguments);

typedef struct LotsClosure {
  LotsHeapObject header;
  LotsClosureFunction function;
  size_t arity;
  LotsValue environment;
} LotsClosure;

typedef struct LotsCell {
  LotsHeapObject header;
  LotsValue value;
} LotsCell;

LotsValue lots_cell_new(LotsValue value);
LotsValue lots_cell_get(LotsValue cell);
void lots_cell_set(LotsValue cell, LotsValue value);
LotsValue lots_closure_new(LotsClosureFunction function, size_t arity, size_t capture_count,
                           const LotsValue *captures);
LotsValue lots_environment_get(LotsEnvironment *environment, size_t index);
LotsValue lots_closure_call(LotsValue closure, size_t argc, const LotsValue *arguments);

#endif
