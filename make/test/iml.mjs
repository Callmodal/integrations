/**
 * A small interpreter of the IML that this app uses, so that its JSON can be tested without Make. It covers the
 * operators and functions listed in Make's IML documentation that appear in these files, and throws on anything else.
 * It is not Make's engine: how Make treats missing values is an assumption (they are left out of requests).
 */
import { createHash } from "node:crypto";

const isMissing = (value) => value === undefined || value === null || value === "";

const FUNCTIONS = {
  contains: (list, value) => (list ?? []).includes(value),
  createJSON: (value) => JSON.stringify(value),
  encodeURL: (text) => encodeURIComponent(text ?? ""),
  if: (condition, yes, no) => (condition ? yes : no),
  ifempty: (value, fallback) => (isMissing(value) ? fallback : value),
  length: (value) => value?.length ?? 0,
  omit: (object, ...keys) =>
    Object.fromEntries(Object.entries(object ?? {}).filter(([key]) => !keys.includes(key))),
  pick: (object, ...keys) =>
    Object.fromEntries(Object.entries(object ?? {}).filter(([key]) => keys.includes(key))),
  sha256: (text) => createHash("sha256").update(text).digest("hex"),
  toCollection: (list, key, value) =>
    list && Object.fromEntries(list.map((item) => [item[key], item[value]])),
  toString: (value) => (value instanceof Date ? value.toISOString() : String(value ?? "")),
};

const TOKEN =
  /\s*(?:(\d+(?:\.\d+)?)|'([^']*)'|`([^`]*)`|([A-Za-z_][\w]*)|(===|!==|==|!=|<=|>=|&&|\|\||[=<>!+\-*/().,[\]]))/y;

function tokenize(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.trimEnd().length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(source);
    if (!match) {
      throw new SyntaxError(`IML: unexpected text at ${at} in ${source}`);
    }
    const [, number, text, quoted, name, operator] = match;
    if (number !== undefined) tokens.push({ kind: "value", value: Number(number) });
    else if (text !== undefined) tokens.push({ kind: "value", value: text });
    else if (quoted !== undefined) tokens.push({ kind: "name", value: quoted });
    else if (name !== undefined) tokens.push({ kind: "name", value: name });
    else tokens.push({ kind: "operator", value: operator });
  }
  return tokens;
}

const PRECEDENCE = {
  "||": 1,
  "&&": 2,
  "=": 3,
  "==": 3,
  "===": 3,
  "!=": 3,
  "!==": 3,
  "<": 4,
  "<=": 4,
  ">": 4,
  ">=": 4,
  "+": 5,
  "-": 5,
  "*": 6,
  "/": 6,
};

function apply(operator, left, right) {
  switch (operator) {
    case "||":
      return left || right;
    case "&&":
      return left && right;
    case "=":
    case "==":
    case "===":
      return left === right;
    case "!=":
    case "!==":
      return left !== right;
    case "<":
      return left < right;
    case "<=":
      return left <= right;
    case ">":
      return left > right;
    case ">=":
      return left >= right;
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "*":
      return left * right;
    default:
      return left / right;
  }
}

/** Evaluate one expression (the text between `{{` and `}}`). */
export function evaluate(source, variables) {
  const tokens = tokenize(source);
  let at = 0;
  const is = (value) => tokens[at]?.kind === "operator" && tokens[at].value === value;
  const expect = (value) => {
    if (!is(value)) {
      throw new SyntaxError(`IML: expected '${value}' in ${source}`);
    }
    at += 1;
  };

  function primary() {
    const token = tokens[at];
    if (!token) {
      throw new SyntaxError(`IML: unexpected end of ${source}`);
    }
    at += 1;
    if (token.kind === "operator") {
      if (token.value === "!") return !postfix(primary());
      if (token.value === "(") {
        const value = expression(1);
        expect(")");
        return value;
      }
      throw new SyntaxError(`IML: unexpected '${token.value}' in ${source}`);
    }
    if (token.kind === "value") return token.value;
    if (is("(")) {
      const call = FUNCTIONS[token.value];
      if (!call) {
        throw new ReferenceError(`IML: unknown function ${token.value}`);
      }
      at += 1;
      const args = [];
      while (!is(")")) {
        args.push(expression(1));
        if (!is(")")) expect(",");
      }
      at += 1;
      return call(...args);
    }
    if (token.value === "true") return true;
    if (token.value === "false") return false;
    if (!(token.value in variables)) {
      throw new ReferenceError(`IML: unknown variable ${token.value} in ${source}`);
    }
    return variables[token.value];
  }

  function postfix(value) {
    let current = value;
    for (;;) {
      if (is(".")) {
        at += 1;
        current = current?.[tokens[at].value];
        at += 1;
      } else if (is("[")) {
        at += 1;
        const index = expression(1);
        expect("]");
        // IML counts array items from 1.
        current = current?.[index - 1];
      } else {
        return current;
      }
    }
  }

  function expression(minimum) {
    let left = postfix(primary());
    while (tokens[at]?.kind === "operator" && PRECEDENCE[tokens[at].value] >= minimum) {
      const operator = tokens[at].value;
      at += 1;
      left = apply(operator, left, expression(PRECEDENCE[operator] + 1));
    }
    return left;
  }

  const result = expression(1);
  if (at !== tokens.length) {
    throw new SyntaxError(`IML: text left over in ${source}`);
  }
  return result;
}

/** Fill in a template: a whole `{{expression}}` keeps its type, text around expressions makes a string. */
export function render(template, variables) {
  if (typeof template === "string") {
    const whole = /^\{\{((?:(?!\}\}).)*)\}\}$/s.exec(template);
    if (whole) {
      return evaluate(whole[1], variables);
    }
    return template.replace(/\{\{(.*?)\}\}/gs, (_, source) => evaluate(source, variables) ?? "");
  }
  if (Array.isArray(template)) {
    return template.map((item) => render(item, variables));
  }
  if (template && typeof template === "object") {
    const output = {};
    for (const [key, value] of Object.entries(template)) {
      const rendered = render(value, variables);
      if (key === "{{...}}") Object.assign(output, rendered);
      else output[key] = rendered;
    }
    return output;
  }
  return template;
}
