#include "lots_type_error.h"

#include "lots_exception.h"
#include "lots_object.h"
#include "lots_string.h"

LotsValue lots_type_error_new(const char *message) {
  LotsValue text = lots_string_from_ascii(message);
  lots_root_push(&text);
  LotsValue error = lots_error_named("TypeError", text);
  lots_root_restore(lots_root_depth() - 1U);
  return error;
}

_Noreturn void lots_throw_type_error(const char *message) {
  LotsValue error = lots_type_error_new(message);
  lots_throw(error);
}
