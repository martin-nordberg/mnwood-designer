/**
 * Length parser for entry fields [MODEL-07, MODEL-08, MEAS-06]. See docs/design.md §4.
 *
 * Grammar (whitespace matters only for mixed numbers):
 *
 *   expr     := term (('+' | '-') term)*
 *   term     := factor (('*' | '/') factor)*
 *   factor   := '-' factor | '(' expr ')' | name | quantity
 *   name     := [A-Za-z_][A-Za-z0-9_]*                a model parameter [PARAM-05]
 *   quantity := feet | number unit?
 *   feet     := number "'" ('-'? number '"'?)?      inch models only: 1' 2", 1'-2 1/2"
 *   number   := integer (' ' | '-') fraction          mixed: "3 1/2", "3-1/2" (no spaces around '-')
 *             | fraction | decimal                    "7/8", "3.5", ".75"
 *   unit     := '"' | 'in' | 'mm'                     must match the model's units
 *
 * "3 - 1/2" (spaces around '-') is subtraction; "3-1/2" is a mixed number. A trailing '+' or '−'
 * after the last quantity is the formatter's "not exact" mark and is ignored, so formatted text
 * can be parsed back.
 */

import type { Units } from "./units.ts";

export type ParseResult =
  | {
      ok: true;
      value: number /** Parameter names used, in order of first use. */;
      names?: string[];
    }
  | { ok: false; message: string; position: number };

/** Values of named model parameters, for parsing expressions that use them [PARAM-05]. */
export type NameValues = Readonly<Record<string, number>>;

/** A valid parameter name: a letter or underscore, then letters, digits or underscores. */
export function isParameterName(name: string): boolean {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !["in", "mm"].includes(name.toLowerCase());
}

type TokenKind = "num" | "op" | "lparen" | "rparen" | "feet" | "inch" | "unit" | "name";

interface Token {
  kind: TokenKind;
  text: string;
  pos: number;
  /** Whitespace immediately precedes the token. */
  spaced: boolean;
  /** For "num": the literal is an integer (no decimal point). */
  integer?: boolean;
}

class ParseError extends Error {
  constructor(
    message: string,
    readonly position: number,
  ) {
    super(message);
  }
}

const MINUS_SIGNS = new Set(["-", "\u2212"]);

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let spaced = false;
  while (i < input.length) {
    const ch = input.charAt(i);
    if (/\s/.test(ch)) {
      spaced = true;
      i++;
      continue;
    }
    const start = i;
    if (/[0-9.]/.test(ch)) {
      while (i < input.length && /[0-9.]/.test(input.charAt(i))) i++;
      const text = input.slice(start, i);
      if (!/^(\d+\.?\d*|\.\d+)$/.test(text)) throw new ParseError(`Bad number "${text}"`, start);
      tokens.push({ kind: "num", text, pos: start, spaced, integer: !text.includes(".") });
    } else if (ch === "+" || ch === "*" || ch === "/" || MINUS_SIGNS.has(ch)) {
      tokens.push({ kind: "op", text: MINUS_SIGNS.has(ch) ? "-" : ch, pos: start, spaced });
      i++;
    } else if (ch === "\u00d7") {
      tokens.push({ kind: "op", text: "*", pos: start, spaced });
      i++;
    } else if (ch === "(") {
      tokens.push({ kind: "lparen", text: ch, pos: start, spaced });
      i++;
    } else if (ch === ")") {
      tokens.push({ kind: "rparen", text: ch, pos: start, spaced });
      i++;
    } else if (ch === "'" || ch === "\u2032") {
      tokens.push({ kind: "feet", text: "'", pos: start, spaced });
      i++;
    } else if (ch === '"' || ch === "\u2033") {
      tokens.push({ kind: "inch", text: '"', pos: start, spaced });
      i++;
    } else if (/[a-z_]/i.test(ch)) {
      while (i < input.length && /[a-z0-9_]/i.test(input.charAt(i))) i++;
      const text = input.slice(start, i);
      // "in" and "mm" right after a number are units; any other word is a parameter name.
      const prev = tokens[tokens.length - 1];
      const unit = /^(in|mm)$/i.test(text) && prev?.kind === "num";
      if (unit || (/^[a-z]+$/i.test(text) && !/[0-9_]/.test(text) && prev?.kind === "num"))
        tokens.push({ kind: "unit", text: text.toLowerCase(), pos: start, spaced });
      else tokens.push({ kind: "name", text, pos: start, spaced });
    } else {
      throw new ParseError(`Unexpected "${ch}"`, start);
    }
    spaced = false;
  }
  return tokens;
}

class Parser {
  private i = 0;
  readonly used: string[] = [];

  constructor(
    private readonly tokens: Token[],
    private readonly units: Units,
    private readonly length: number,
    private readonly names: NameValues = {},
  ) {}

  parse(): number {
    if (this.tokens.length === 0) throw new ParseError("Enter a value", 0);
    const value = this.expr();
    // Ignore a trailing "not exact" mark from the formatter: "3 5/16+".
    const mark = this.peek();
    if (
      mark?.kind === "op" &&
      (mark.text === "+" || mark.text === "-") &&
      this.i === this.tokens.length - 1
    ) {
      this.i++;
    }
    const rest = this.peek();
    if (rest) throw new ParseError(`Unexpected "${rest.text}"`, rest.pos);
    if (!Number.isFinite(value)) throw new ParseError("Result is not a number", 0);
    return value;
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.i + offset];
  }

  private next(): Token {
    const t = this.tokens[this.i++];
    if (!t) throw new ParseError("Incomplete value", this.length);
    return t;
  }

  private isOp(t: Token | undefined, text: string): boolean {
    return t?.kind === "op" && t.text === text;
  }

  private expr(): number {
    let value = this.term();
    for (;;) {
      const t = this.peek();
      if (!(this.isOp(t, "+") || this.isOp(t, "-"))) return value;
      // A trailing '+'/'−' with nothing after it is the inexact mark, handled by parse().
      if (this.peek(1) === undefined) return value;
      this.i++;
      const rhs = this.term();
      value = t?.text === "+" ? value + rhs : value - rhs;
    }
  }

  private term(): number {
    let value = this.factor();
    for (;;) {
      const t = this.peek();
      if (!(this.isOp(t, "*") || this.isOp(t, "/"))) return value;
      this.i++;
      const rhs = this.factor();
      if (t?.text === "/") {
        if (rhs === 0) throw new ParseError("Division by zero", t.pos);
        value /= rhs;
      } else {
        value *= rhs;
      }
    }
  }

  private factor(): number {
    const t = this.peek();
    if (!t) throw new ParseError("Incomplete value", this.length);
    if (this.isOp(t, "-")) {
      this.i++;
      return -this.factor();
    }
    if (t.kind === "lparen") {
      this.i++;
      const value = this.expr();
      const close = this.next();
      if (close.kind !== "rparen") throw new ParseError('Missing ")"', close.pos);
      return value;
    }
    if (t.kind === "name") {
      this.i++;
      const value = Object.hasOwn(this.names, t.text) ? this.names[t.text] : undefined;
      if (value === undefined) throw new ParseError(`Unknown name "${t.text}"`, t.pos);
      if (!this.used.includes(t.text)) this.used.push(t.text);
      return value;
    }
    return this.quantity();
  }

  private quantity(): number {
    const first = this.peek();
    if (first?.kind !== "num") {
      throw new ParseError(
        first ? `Unexpected "${first.text}"` : "Incomplete value",
        first?.pos ?? this.length,
      );
    }
    const value = this.number();
    const after = this.peek();
    if (after?.kind === "feet") {
      if (this.units !== "in")
        throw new ParseError("Feet are not used in a metric model", after.pos);
      this.i++;
      return value * 12 + this.inchesAfterFeet();
    }
    this.unit();
    return value;
  }

  /** Optional inches after feet: 1' 2", 1'2", 1'-2 1/2". */
  private inchesAfterFeet(): number {
    let t = this.peek();
    // "1'-2": a hyphen glued to the feet mark separates feet and inches.
    if (
      this.isOp(t, "-") &&
      t &&
      !t.spaced &&
      this.peek(1)?.kind === "num" &&
      !this.peek(1)?.spaced
    ) {
      this.i++;
      t = this.peek();
    }
    if (t?.kind !== "num") return 0;
    const inches = this.number();
    if (this.peek()?.kind === "inch") this.i++;
    return inches;
  }

  private unit(): void {
    const t = this.peek();
    if (t?.kind === "inch") {
      if (this.units !== "in") throw new ParseError("Use millimeters in a metric model", t.pos);
      this.i++;
    } else if (t?.kind === "unit") {
      if (t.text === "in") {
        if (this.units !== "in") throw new ParseError("Use millimeters in a metric model", t.pos);
      } else if (t.text === "mm") {
        if (this.units !== "mm") throw new ParseError("Use inches in an inch model", t.pos);
      } else {
        throw new ParseError(`Unknown unit "${t.text}"`, t.pos);
      }
      this.i++;
    }
  }

  /** integer, decimal, fraction, or mixed number ("3 1/2", "3-1/2"). */
  private number(): number {
    const first = this.next();
    const whole = Number(first.text);
    if (!first.integer) return whole;

    // Fraction glued together: "7/8".
    if (this.isGluedFraction(0)) return this.fraction(whole);

    // Mixed number with a space: "3 1/2".
    const t = this.peek();
    if (t?.kind === "num" && t.integer && t.spaced && this.isGluedFraction(1)) {
      this.i++;
      return whole + this.fraction(Number(t.text));
    }
    // Mixed number with a hyphen and no spaces: "3-1/2".
    const n = this.peek(1);
    if (
      this.isOp(t, "-") &&
      t &&
      !t.spaced &&
      n?.kind === "num" &&
      n.integer &&
      !n.spaced &&
      this.isGluedFraction(2)
    ) {
      this.i += 2;
      return whole + this.fraction(Number(n.text));
    }
    return whole;
  }

  /** The tokens at `offset` are "/" integer, with no spaces: the rest of a fraction. */
  private isGluedFraction(offset: number): boolean {
    const slash = this.peek(offset);
    const den = this.peek(offset + 1);
    return (
      this.isOp(slash, "/") && !slash?.spaced && den?.kind === "num" && !!den.integer && !den.spaced
    );
  }

  private fraction(numerator: number): number {
    this.i++; // "/"
    const den = this.next();
    const denominator = Number(den.text);
    if (denominator === 0) throw new ParseError("Division by zero", den.pos);
    return numerator / denominator;
  }
}

/** Parse a length or an arithmetic expression of lengths in the model's units. */
export function parseLength(input: string, units: Units, names?: NameValues): ParseResult {
  try {
    const tokens = tokenize(input);
    const parser = new Parser(tokens, units, input.length, names);
    const value = parser.parse();
    return parser.used.length ? { ok: true, value, names: parser.used } : { ok: true, value };
  } catch (e) {
    if (e instanceof ParseError) return { ok: false, message: e.message, position: e.position };
    throw e;
  }
}
