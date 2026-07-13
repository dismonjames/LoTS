#ifndef LOTS_GC_H
#define LOTS_GC_H

#include "lots_runtime.h"

void lots_gc_collect(void);
void lots_gc_mark_value(LotsValue value);

#endif
