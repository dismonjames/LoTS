#include "lots_json.h"

#include <ctype.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>

#include "lots_array.h"
#include "lots_dynamic.h"
#include "lots_exception.h"
#include "lots_object.h"
#include "lots_string.h"
#include "lots_type_error.h"

typedef struct LotsJsonParser {
  const uint16_t *data;
  size_t length;
  size_t offset;
  size_t depth;
} LotsJsonParser;

static const LotsShape lots_json_object_shape = {0U, 0U, NULL};

static _Noreturn void lots_json_error(const char *message) {
  LotsValue text = lots_string_from_ascii(message);
  lots_root_push(&text);
  LotsValue error = lots_error_named("SyntaxError", text);
  lots_root_restore(lots_root_depth() - 1U);
  lots_throw(error);
}

static void lots_json_space(LotsJsonParser *parser) {
  while (parser->offset < parser->length) {
    uint16_t unit = parser->data[parser->offset];
    if (unit != ' ' && unit != '\n' && unit != '\r' && unit != '\t') break;
    ++parser->offset;
  }
}

static uint16_t lots_json_take(LotsJsonParser *parser) {
  if (parser->offset >= parser->length) lots_json_error("unexpected end of JSON input");
  return parser->data[parser->offset++];
}

static int lots_json_hex(uint16_t unit) {
  if (unit >= '0' && unit <= '9') return (int)(unit - '0');
  if (unit >= 'a' && unit <= 'f') return (int)(unit - 'a' + 10);
  if (unit >= 'A' && unit <= 'F') return (int)(unit - 'A' + 10);
  return -1;
}

static LotsValue lots_json_string(LotsJsonParser *parser) {
  if (lots_json_take(parser) != '"') lots_json_error("expected JSON string");
  size_t capacity = 16U;
  size_t length = 0U;
  uint16_t *data = malloc(capacity * sizeof(*data));
  if (data == NULL) lots_throw_type_error("JSON string allocation failed");
  while (parser->offset < parser->length) {
    uint16_t unit = lots_json_take(parser);
    if (unit == '"') {
      LotsValue result = lots_string_new(data, length);
      free(data);
      return result;
    }
    if (unit < 0x20U) {
      free(data);
      lots_json_error("unescaped control character in JSON string");
    }
    if (unit == '\\') {
      uint16_t escape = lots_json_take(parser);
      if (escape == '"' || escape == '\\' || escape == '/') unit = escape;
      else if (escape == 'b') unit = '\b';
      else if (escape == 'f') unit = '\f';
      else if (escape == 'n') unit = '\n';
      else if (escape == 'r') unit = '\r';
      else if (escape == 't') unit = '\t';
      else if (escape == 'u') {
        unsigned value = 0U;
        for (size_t i = 0U; i < 4U; ++i) {
          int digit = lots_json_hex(lots_json_take(parser));
          if (digit < 0) {
            free(data);
            lots_json_error("invalid Unicode escape in JSON string");
          }
          value = value * 16U + (unsigned)digit;
        }
        unit = (uint16_t)value;
      } else {
        free(data);
        lots_json_error("invalid escape in JSON string");
      }
    }
    if (length == capacity) {
      if (capacity > SIZE_MAX / 2U || capacity * 2U > SIZE_MAX / sizeof(*data)) {
        free(data);
        lots_throw_type_error("JSON string capacity overflow");
      }
      capacity *= 2U;
      uint16_t *next = realloc(data, capacity * sizeof(*data));
      if (next == NULL) {
        free(data);
        lots_throw_type_error("JSON string allocation failed");
      }
      data = next;
    }
    data[length++] = unit;
  }
  free(data);
  lots_json_error("unterminated JSON string");
}

static LotsValue lots_json_value(LotsJsonParser *parser);

static LotsValue lots_json_array(LotsJsonParser *parser) {
  (void)lots_json_take(parser);
  LotsValue array = lots_array_new(0U, NULL);
  lots_root_push(&array);
  lots_json_space(parser);
  if (parser->offset < parser->length && parser->data[parser->offset] == ']') {
    ++parser->offset;
  } else {
    for (;;) {
      LotsValue element = lots_json_value(parser);
      lots_root_push(&element);
      (void)lots_array_push(array, element);
      lots_root_restore(lots_root_depth() - 1U);
      lots_json_space(parser);
      uint16_t separator = lots_json_take(parser);
      if (separator == ']') break;
      if (separator != ',') lots_json_error("expected ',' or ']' in JSON array");
    }
  }
  lots_root_restore(lots_root_depth() - 1U);
  return array;
}

static LotsValue lots_json_object(LotsJsonParser *parser) {
  (void)lots_json_take(parser);
  LotsValue object = lots_object_new(&lots_json_object_shape, NULL);
  lots_root_push(&object);
  lots_json_space(parser);
  if (parser->offset < parser->length && parser->data[parser->offset] == '}') {
    ++parser->offset;
  } else {
    for (;;) {
      lots_json_space(parser);
      LotsValue key = lots_json_string(parser);
      lots_root_push(&key);
      lots_json_space(parser);
      if (lots_json_take(parser) != ':') lots_json_error("expected ':' in JSON object");
      LotsValue value = lots_json_value(parser);
      lots_root_push(&value);
      (void)lots_dynamic_set(object, key, value);
      lots_root_restore(lots_root_depth() - 2U);
      lots_json_space(parser);
      uint16_t separator = lots_json_take(parser);
      if (separator == '}') break;
      if (separator != ',') lots_json_error("expected ',' or '}' in JSON object");
    }
  }
  lots_root_restore(lots_root_depth() - 1U);
  return object;
}

static bool lots_json_word(LotsJsonParser *parser, const char *word) {
  size_t length = strlen(word);
  if (length > parser->length - parser->offset) return false;
  for (size_t i = 0U; i < length; ++i)
    if (parser->data[parser->offset + i] != (uint8_t)word[i]) return false;
  parser->offset += length;
  return true;
}

static LotsValue lots_json_number(LotsJsonParser *parser) {
  size_t start = parser->offset;
  if (parser->data[parser->offset] == '-') ++parser->offset;
  if (parser->offset >= parser->length) lots_json_error("invalid JSON number");
  if (parser->data[parser->offset] == '0') ++parser->offset;
  else {
    if (parser->data[parser->offset] < '1' || parser->data[parser->offset] > '9')
      lots_json_error("invalid JSON number");
    while (parser->offset < parser->length && parser->data[parser->offset] >= '0' &&
           parser->data[parser->offset] <= '9') ++parser->offset;
  }
  if (parser->offset < parser->length && parser->data[parser->offset] == '.') {
    ++parser->offset;
    if (parser->offset >= parser->length || parser->data[parser->offset] < '0' ||
        parser->data[parser->offset] > '9') lots_json_error("invalid JSON number");
    while (parser->offset < parser->length && parser->data[parser->offset] >= '0' &&
           parser->data[parser->offset] <= '9') ++parser->offset;
  }
  if (parser->offset < parser->length &&
      (parser->data[parser->offset] == 'e' || parser->data[parser->offset] == 'E')) {
    ++parser->offset;
    if (parser->offset < parser->length &&
        (parser->data[parser->offset] == '+' || parser->data[parser->offset] == '-'))
      ++parser->offset;
    if (parser->offset >= parser->length || parser->data[parser->offset] < '0' ||
        parser->data[parser->offset] > '9') lots_json_error("invalid JSON exponent");
    while (parser->offset < parser->length && parser->data[parser->offset] >= '0' &&
           parser->data[parser->offset] <= '9') ++parser->offset;
  }
  size_t length = parser->offset - start;
  if (length >= 128U) lots_json_error("JSON number is too long");
  char text[128];
  for (size_t i = 0U; i < length; ++i) text[i] = (char)parser->data[start + i];
  text[length] = '\0';
  char *end = NULL;
  double value = strtod(text, &end);
  if (end == NULL || *end != '\0' || !isfinite(value)) lots_json_error("invalid JSON number");
  return lots_value_number(value);
}

static LotsValue lots_json_value(LotsJsonParser *parser) {
  lots_json_space(parser);
  if (++parser->depth > 256U) lots_json_error("JSON nesting limit exceeded");
  if (parser->offset >= parser->length) lots_json_error("unexpected end of JSON input");
  uint16_t unit = parser->data[parser->offset];
  LotsValue result;
  if (unit == '"') result = lots_json_string(parser);
  else if (unit == '[') result = lots_json_array(parser);
  else if (unit == '{') result = lots_json_object(parser);
  else if (unit == 't' && lots_json_word(parser, "true")) result = lots_value_boolean(true);
  else if (unit == 'f' && lots_json_word(parser, "false")) result = lots_value_boolean(false);
  else if (unit == 'n' && lots_json_word(parser, "null")) result = lots_value_null();
  else if (unit == '-' || (unit >= '0' && unit <= '9')) result = lots_json_number(parser);
  else lots_json_error("invalid JSON value");
  --parser->depth;
  return result;
}

LotsValue lots_json_parse(LotsValue source) {
  if (source.tag != LOTS_VALUE_HEAP || source.as.heap == NULL ||
      source.as.heap->kind != LOTS_HEAP_STRING)
    lots_throw_type_error("JSON.parse requires a string");
  LotsString *string = (LotsString *)source.as.heap;
  LotsJsonParser parser = {string->data, string->length, 0U, 0U};
  LotsValue result = lots_json_value(&parser);
  lots_json_space(&parser);
  if (parser.offset != parser.length) lots_json_error("unexpected trailing JSON input");
  return result;
}
