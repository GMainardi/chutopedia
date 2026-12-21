// Normalização, dicionário de lemas e correção de typos.

export function unacc(s) {
  return s.normalize("NFD").replace(/\p{M}/gu, "");
}

// Reserva para palavras fora do dicionário (nomes próprios, termos técnicos):
// só reduz o plural (passo de plural do RSLP), para não juntar nomes diferentes.
export function lightStem(u) {
  if (u.length <= 3 || !u.endsWith("s")) return u;
  const rules = [
    ["oes", "ao"], ["aes", "ao"], ["ais", "al"], ["eis", "el"], ["ois", "ol"],
    ["les", "l"], ["res", "r"], ["zes", "z"], ["ns", "m"],
  ];
  for (const [suf, rep] of rules) {
    if (u.endsWith(suf) && u.length - suf.length >= 2) return u.slice(0, -suf.length) + rep;
  }
  if (u.endsWith("ss") || u.endsWith("us") || u.endsWith("is")) return u;
  return u.slice(0, -1);
}

// Distância de Damerau-Levenshtein (transposição adjacente), com corte em `max`.
export function distance(a, b, max) {
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let prev2 = null, prev = new Array(lb + 1), cur = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2] + 1);
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    const t = prev2 || new Array(lb + 1);
    prev2 = prev; prev = cur; cur = t;
  }
  return prev[lb];
}

// Quantos erros aceitar, pelo tamanho da palavra chutada.
export function typoTolerance(len) {
  if (len <= 4) return 0;
  if (len <= 8) return 1;
  return 2;
}

export class Dictionary {
  // data/dict.txt: "sem_acento[\tcom_acento[\tchave]]", ordenado por sem_acento.
  constructor(text, familiesText = "") {
    // lema -> família (morte, morrer, morto -> ~mort): chutar um revela os outros
    this.families = new Map();
    for (const l of familiesText.split("\n")) {
      const i = l.indexOf("\t");
      if (i > 0) this.families.set(l.slice(0, i), l.slice(i + 1));
    }
    const lines = text.split("\n");
    if (lines[lines.length - 1] === "") lines.pop();
    this.lines = lines;
    this.us = lines.map((l) => {
      const i = l.indexOf("\t");
      return i < 0 ? l : l.slice(0, i);
    });
  }

  static async load(url, familiesUrl) {
    const [r, f] = await Promise.all([fetch(url), familiesUrl ? fetch(familiesUrl) : null]);
    if (!r.ok) throw new Error("Não consegui carregar o dicionário");
    return new Dictionary(await r.text(), f && f.ok ? await f.text() : "");
  }

  withFamilies(keys) {
    const out = new Set(keys);
    for (const k of keys) { const f = this.families.get(k); if (f) out.add(f); }
    return [...out];
  }

  _first(u) {
    let lo = 0, hi = this.us.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.us[mid] < u) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  has(u) {
    const i = this._first(u);
    return i < this.us.length && this.us[i] === u;
  }

  // [{form, keys}] para uma forma sem acento. Uma forma pode ter mais de um lema (vi: ver, vir).
  entries(u) {
    const out = [];
    for (let i = this._first(u); i < this.us.length && this.us[i] === u; i++) out.push(this.lineAt(i));
    return out;
  }

  // Chaves de uma palavra (minúscula). Com acento (ou exact), usa só a forma exata
  // quando ela existe; sem acento, aceita todas as formas com aquela grafia.
  keysFor(word, exact = false) {
    const u = unacc(word);
    const es = this.entries(u);
    if (!es.length) return { keys: this.withFamilies([lightStem(u)]), known: false };
    if (exact || word !== u) {
      const ex = es.filter((e) => e.form === word);
      if (ex.length) return { keys: this.withFamilies(unique(ex.flatMap((e) => e.keys))), known: true };
    }
    return { keys: this.withFamilies(unique(es.flatMap((e) => e.keys))), known: true };
  }

  // Formas do dicionário a até `max` de distância de `u`.
  near(u, max) {
    const out = [];
    for (let i = 0; i < this.us.length; i++) {
      const w = this.us[i];
      if (Math.abs(w.length - u.length) > max) continue;
      const d = distance(u, w, max);
      if (d <= max) out.push({ u: w, d, i });
    }
    return out;
  }

  lineAt(i) {
    const p = this.lines[i].split("\t");
    return { form: p[1] || p[0], keys: (p[2] || p[0]).split(",") };
  }
}

function unique(a) {
  return [...new Set(a)];
}
