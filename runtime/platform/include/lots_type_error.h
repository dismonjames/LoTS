#ifndef LOTS_TYPE_ERROR_H
#define LOTS_TYPE_ERROR_H

#include "lots_runtime.h"

LotsValue lots_type_error_new(const char *message);
_Noreturn void lots_throw_type_error(const char *message);

#endif
