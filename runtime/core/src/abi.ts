export const runtimeAbi = {
  initialize: "lots_runtime_init",
  shutdown: "lots_runtime_shutdown",
  rootDepth: "lots_root_depth",
  rootPush: "lots_root_push",
  rootRestore: "lots_root_restore",
  throwValue: "lots_throw",
  closureCall: "lots_closure_call",
} as const;

export const runtimeHeaders = {
  core: "lots_runtime.h",
  string: "lots_string.h",
  array: "lots_array.h",
  object: "lots_object.h",
  closure: "lots_closure.h",
  exception: "lots_exception.h",
} as const;
