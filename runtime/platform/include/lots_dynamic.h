#ifndef LOTS_DYNAMIC_H
#define LOTS_DYNAMIC_H

#include "lots_runtime.h"

bool lots_value_truthy(LotsValue value);
LotsValue lots_value_typeof(LotsValue value);
LotsValue lots_value_unary(const char *operator_name, LotsValue value);
LotsValue lots_value_binary(const char *operator_name, LotsValue left, LotsValue right);
double lots_value_require_number(LotsValue value);
bool lots_value_require_boolean(LotsValue value);
LotsValue lots_dynamic_get(LotsValue object, LotsValue key);
LotsValue lots_dynamic_set(LotsValue object, LotsValue key, LotsValue value);
bool lots_dynamic_delete(LotsValue object, LotsValue key);
bool lots_dynamic_has(LotsValue object, LotsValue key);
LotsValue lots_dynamic_call(LotsValue callee, size_t argc, const LotsValue *arguments);
bool lots_value_is_array(LotsValue value);

#endif
