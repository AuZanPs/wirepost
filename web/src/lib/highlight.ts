/** Tiny, dependency-free tokenizer for the code samples we ship (JSON, shell, JS/TS, Go, Python). */
export type Lang = "json" | "bash" | "js" | "go" | "python" | "http" | "text";
export interface Token {
  t: "key" | "str" | "num" | "kw" | "com" | "punc" | "plain";
  v: string;
}

const KEYWORDS: Record<string, Set<string>> = {
  js: new Set("import from export const let var function return if else await async new throw try catch for of in true false null undefined typeof".split(" ")),
  go: new Set("package import func return if else var const type struct for range go defer nil true false err string int64 byte map".split(" ")),
  python: new Set("import from def return if else elif for in not and or None True False raise try except with as".split(" ")),
  bash: new Set("curl export echo".split(" ")),
  json: new Set(["true", "false", "null"]),
  http: new Set(["POST", "GET", "PATCH", "DELETE", "HTTP/1.1"]),
  text: new Set(),
};

export function tokenize(code: string, lang: Lang): Token[] {
  if (lang === "text") return [{ t: "plain", v: code }];
  const out: Token[] = [];
  const kw = KEYWORDS[lang] ?? new Set<string>();
  const lineComment = lang === "bash" || lang === "python" ? "#" : "//";
  let i = 0;
  const push = (t: Token["t"], v: string) => {
    const last = out[out.length - 1];
    if (last && last.t === t && t === "plain") last.v += v;
    else out.push({ t, v });
  };
  while (i < code.length) {
    const c = code[i]!;
    // comments
    if (lang !== "json" && code.startsWith(lineComment, i) && (lang !== "bash" || i === 0 || /\s/.test(code[i - 1]!))) {
      const end = code.indexOf("\n", i);
      const stop = end === -1 ? code.length : end;
      push("com", code.slice(i, stop));
      i = stop;
      continue;
    }
    // strings
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < code.length && code[j] !== c) {
        if (code[j] === "\\") j++;
        j++;
      }
      const s = code.slice(i, j + 1);
      let isKey = false;
      if (lang === "json") {
        let k = j + 1;
        while (k < code.length && (code[k] === " " || code[k] === "\t")) k++;
        isKey = code[k] === ":";
      }
      push(isKey ? "key" : "str", s);
      i = j + 1;
      continue;
    }
    // numbers
    if (/[0-9]/.test(c) && (i === 0 || !/[A-Za-z_]/.test(code[i - 1]!))) {
      let j = i;
      while (j < code.length && /[0-9._]/.test(code[j]!)) j++;
      push("num", code.slice(i, j));
      i = j;
      continue;
    }
    // words
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < code.length && /[A-Za-z0-9_$/.-]/.test(code[j]!) && !(code[j] === "." && lang !== "http" && lang !== "bash")) j++;
      if (j === i) j = i + 1;
      const w = code.slice(i, j);
      push(kw.has(w) ? "kw" : "plain", w);
      i = j;
      continue;
    }
    if (/[{}[\]()<>,:;=]/.test(c)) {
      push("punc", c);
      i++;
      continue;
    }
    push("plain", c);
    i++;
  }
  return out;
}
