/**
 * The text of a STEP file (ISO 10303-21, "Part 21"): entities by number, with their arguments. Written from the
 * format's published structure; no CAD library is used (docs/09-kicad-basics.md, K13).
 */
export class Ref {
  readonly id: number;
  constructor(id: number) {
    this.id = id;
  }
}
/** Text, `.ENUM.`, number, reference, list, a value with its type, or nothing ($ and *). */
export type StepValue = string | number | Ref | StepValue[] | StepTyped | null;
export interface StepTyped {
  type: string;
  args: StepValue[];
}
/** One entity: a single type, or the parts of a complex one. */
export type StepEntity = StepTyped[];
export type StepFile = Map<number, StepEntity>;

export class StepProblem extends Error {}

/** The DATA section without comments. */
export function stepData(text: string): string {
  if (!/^\s*ISO-10303-21\s*;/.test(text)) throw new StepProblem('This is not a STEP file.');
  // Strings are kept as they are: a comment sign inside one is text.
  const bare = text.replace(/'(?:[^']|'')*'|\/\*[\s\S]*?\*\//g, (m) => (m[0] === "'" ? m : ' '));
  const from = /\bDATA\s*(?:\([^;]*\))?\s*;/.exec(bare);
  const end = bare.lastIndexOf('ENDSEC');
  if (!from || end < from.index) throw new StepProblem('The STEP file has no data section.');
  return bare.slice(from.index + from[0].length, end);
}

export function parseStep(text: string): StepFile {
  const s = stepData(text);
  const out: StepFile = new Map();
  let i = 0;
  const bad = () => new StepProblem(`The STEP file cannot be read near "${s.slice(i, i + 30).trim()}".`);
  const ws = () => {
    for (let c = s.charCodeAt(i); c === 32 || c === 10 || c === 13 || c === 9; c = s.charCodeAt(++i));
  };
  const isWord = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 45;
  const word = () => {
    const a = i;
    while (isWord(s.charCodeAt(i))) i++;
    if (a === i) throw bad();
    return s.slice(a, i).toUpperCase();
  };
  const list = (): StepValue[] => {
    if (s[i] !== '(') throw bad();
    i++;
    const l: StepValue[] = [];
    for (;;) {
      ws();
      const c = s[i];
      if (c === ')') return i++, l;
      if (c === ',') {
        i++;
        continue;
      }
      if (c === undefined) throw bad();
      l.push(value(c));
    }
  };
  const value = (c: string): StepValue => {
    if (c === '(') return list();
    if (c === '#') {
      const a = ++i;
      while (s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57) i++;
      return new Ref(Number(s.slice(a, i)));
    }
    if (c === "'") {
      const a = ++i;
      for (;;) {
        i = s.indexOf("'", i);
        if (i < 0) throw new StepProblem('The STEP file ends inside a text.');
        if (s[i + 1] !== "'") break;
        i += 2;
      }
      return s.slice(a, i++).replace(/''/g, "'");
    }
    if (c === '$' || c === '*') return i++, null;
    if (c === '.' && !/[0-9]/.test(s[i + 1] ?? '')) {
      const e = s.indexOf('.', i + 1);
      const v = s.slice(i, e + 1);
      i = e + 1;
      return v;
    }
    if (/[-+.0-9]/.test(c)) {
      const a = i++;
      while (/[-+.0-9eE]/.test(s[i] ?? '')) i++;
      return Number(s.slice(a, i));
    }
    if (c === '"') {
      const e = s.indexOf('"', i + 1);
      const v = s.slice(i, e + 1);
      i = e + 1;
      return v;
    }
    const type = word();
    ws();
    return { type, args: list() };
  };
  for (;;) {
    ws();
    if (i >= s.length) return out;
    if (s[i] !== '#') throw bad();
    const a = ++i;
    while (s.charCodeAt(i) >= 48 && s.charCodeAt(i) <= 57) i++;
    const id = Number(s.slice(a, i));
    ws();
    if (s[i++] !== '=') throw bad();
    ws();
    const e: StepEntity = [];
    if (s[i] === '(') {
      i++;
      for (ws(); s[i] !== ')'; ws()) {
        if (i >= s.length) throw bad();
        const type = word();
        ws();
        e.push({ type, args: list() });
      }
      i++;
    } else {
      const type = word();
      ws();
      e.push({ type, args: list() });
    }
    ws();
    if (s[i++] !== ';') throw bad();
    out.set(id, e);
  }
}

/** The part of an entity with this type. */
export const partOf = (e: StepEntity | undefined, ...types: string[]): StepTyped | undefined => e?.find((t) => types.includes(t.type));

/** The statements of a data section with every number raised by `by`, to put one file's entities into another. */
export function renumber(data: string, by: number): string {
  return data.replace(/'(?:[^']|'')*'|#(\d+)/g, (m, n: string | undefined) => (n === undefined ? m : `#${Number(n) + by}`)).trim();
}
