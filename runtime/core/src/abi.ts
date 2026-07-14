export const runtimeAbi = {
  initialize: "lots_runtime_init",
  shutdown: "lots_runtime_shutdown",
  rootDepth: "lots_root_depth",
  rootPush: "lots_root_push",
  rootRestore: "lots_root_restore",
  throwValue: "lots_throw",
  closureCall: "lots_closure_call",
  dynamicBinary: "lots_value_binary",
  dynamicPropertyGet: "lots_dynamic_get",
  dynamicPropertySet: "lots_dynamic_set",
  dynamicCall: "lots_dynamic_call",
  jsonParse: "lots_json_parse",
  jsonStringify: "lots_json_stringify",
} as const;

export const runtimeHeaders = {
  core: "lots_runtime.h",
  string: "lots_string.h",
  array: "lots_array.h",
  object: "lots_object.h",
  closure: "lots_closure.h",
  exception: "lots_exception.h",
  value: "lots_value.h",
  dynamic: "lots_dynamic.h",
  json: "lots_json.h",
  typeError: "lots_type_error.h",
} as const;
