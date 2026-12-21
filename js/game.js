// Regras do jogo: tokenização, palavras reveladas, chutes, correção de typos, vitória.
import { unacc, typoTolerance, distance } from "./words.js";
import { gameTitle } from "./article.js";

const TOKEN = /([\p{L}\p{M}\p{N}]+)/u;
// algarismos romanos (V, III, XII, XIV...): aparecem revelados como os números.
// Exige I, V ou X para não pegar siglas como DC, CD ou MC.
const ROMAN = /^(?=[MDCLXVI]+$)M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;
const isRoman = (s) => ROMAN.test(s) && /[IVX]/.test(s);
// letras dobradas viram uma: madona, maddona e madonna ficam iguais
const squash = (s) => s.replace(/(\p{L})\1+/gu, "$1");

export class Game {
  constructor(article, dict, stop) {
    this.article = article;
    this.dict = dict;
    this.gram = stop.gramaticais;
    this.gen = stop.genericas;
    this.words = [];      // todos os tokens de palavra
    this.guesses = [];    // {input, used, keys, count}
    this.gaveUp = false;

    const title = gameTitle(article.title);
    this.titleTokens = this._tokenize(title, true);
    // chaves do título: genéricas que aparecem nele ficam escondidas no texto todo
    this.titleKeys = new Set();
    for (const t of this.titleTokens) if (t.w && !t.isNum && !this.gram.has(t.lower)) t.keys.forEach((k) => this.titleKeys.add(k));

    this.blocks = article.blocks.map((b) => ({ ...b, tokens: this._tokenize(b.text, false) }));
    for (const t of [...this.titleTokens, ...this.blocks.flatMap((b) => b.tokens)]) {
      if (!t.w) continue;
      t.free = this._isFree(t);
      t.revealed = t.free;
      this.words.push(t);
    }
    // nomes próprios: palavras que aparecem sempre com maiúscula
    const lowerSeen = new Set(this.words.filter((t) => t.text[0] === t.lower[0]).map((t) => t.u));
    this.names = new Map();
    for (const t of this.words) if (!t.isNum && !t.free && !lowerSeen.has(t.u)) this.names.set(t.u, t.lower);
  }

  // Nome do artigo que só difere do chute por letra dobrada (madona → Madonna)
  _nameLike(u) {
    const sq = squash(u);
    for (const [nu, lower] of this.names) if (nu !== u && squash(nu) === sq) return lower;
    return null;
  }

  _tokenize(text, inTitle) {
    return text.split(TOKEN).filter((s) => s !== "").map((s, i) => {
      if (!TOKEN.test(s)) return { w: false, text: s };
      const lower = s.toLowerCase();
      const isNum = /\p{N}/u.test(s) || isRoman(s);
      const { keys, known } = isNum ? { keys: [lower], known: true } : this.dict.keysFor(lower, true);
      return { w: true, text: s, lower, u: unacc(lower), isNum, keys, known, inTitle, revealed: false, id: 0 };
    });
  }

  _isFree(t) {
    if (t.isNum) return true;
    if (this.gram.has(t.lower)) return true;
    if (this.gen.has(t.lower) && !t.keys.some((k) => this.titleKeys.has(k))) return true;
    return false;
  }

  get won() {
    return this.titleTokens.every((t) => !t.w || t.revealed);
  }

  get over() {
    return this.won || this.gaveUp;
  }

  get guessCount() {
    return this.guesses.filter((g) => !g.hint).length;
  }

  get hintCount() {
    return this.guesses.filter((g) => g.hint).length;
  }

  // Dica: a palavra escondida que mais aparece no texto, fora as do título.
  hint() {
    const groups = new Map(); // key -> {count, forms: Map(lower -> n)}
    for (const t of this.words) {
      if (t.revealed || t.isNum || t.inTitle || t.keys.some((k) => this.titleKeys.has(k))) continue;
      const k = t.keys[0];
      const g = groups.get(k) || { count: 0, forms: new Map() };
      g.count++;
      g.forms.set(t.lower, (g.forms.get(t.lower) || 0) + 1);
      groups.set(k, g);
    }
    if (!groups.size) return null;
    const best = [...groups.values()].reduce((a, b) => (b.count > a.count ? b : a));
    const word = [...best.forms].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    return this.apply(word, word, true);
  }

  matchesFor(keys) {
    const ks = new Set(keys);
    return this.words.filter((t) => !t.isNum && t.keys.some((k) => ks.has(k)));
  }

  // Analisa um chute sem aplicá-lo.
  // Retorna {kind: 'empty'|'free'|'repeat'|'hit'|'miss'|'corrected'|'ambiguous', ...}
  analyze(raw) {
    const input = raw.trim().toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!input || !TOKEN.test(input) || /\s/.test(input)) return { kind: "empty", input };
    if (/\p{N}/u.test(input)) return { kind: "free", input };

    const { keys, known } = this.dict.keysFor(input);
    const free = this.gram.has(input) || (this.gen.has(input) && !keys.some((k) => this.titleKeys.has(k)));
    if (free) return { kind: "free", input };

    const already = this._already(input, input, keys);
    if (already) return already;

    const matches = this.matchesFor(keys);
    if (matches.length) return { kind: "hit", input, used: input, keys, matches };
    if (known) {
      // palavra que existe, mas o artigo tem um nome com a mesma grafia fora a letra dobrada
      const name = this._nameLike(unacc(input));
      if (name) return this._already(input, name, this.dict.keysFor(name).keys) || { kind: "corrected", input, used: name };
      return { kind: "miss", input, used: input, keys };
    }

    // não é palavra conhecida e não está no artigo: tenta corrigir o typo
    const u = unacc(input);
    const max = typoTolerance(u.length);
    if (max === 0) return { kind: "miss", input, used: input, keys };

    const byKey = new Map(); // key -> {word, d, inArticle}
    const consider = (word, key, d, inArticle) => {
      const cur = byKey.get(key);
      if (!cur || d < cur.d || (d === cur.d && inArticle && !cur.inArticle)) byKey.set(key, { word, key, d, inArticle });
    };
    for (const t of this.words) {
      if (t.isNum) continue;
      const d = t.u !== u && squash(t.u) === squash(u) ? 0.5 : levenshteinCheap(u, t.u, max);
      if (d <= max) t.keys.forEach((k) => consider(t.lower, k, d, true));
    }
    for (const c of this.dict.near(u, max)) {
      const { form, keys: ks } = this.dict.lineAt(c.i);
      ks.forEach((k) => consider(form, k, c.d, false));
    }
    if (!byKey.size) return { kind: "miss", input, used: input, keys };
    const best = Math.min(...[...byKey.values()].map((c) => c.d));
    const top = [...byKey.values()].filter((c) => c.d === best);
    // mesma grafia sem acento (história/historia) conta como uma opção só
    const spellings = new Map();
    for (const c of top) {
      const sp = unacc(c.word);
      if (!spellings.has(sp)) spellings.set(sp, []);
      spellings.get(sp).push(c.word);
    }
    const opts = [...spellings].map(([sp, words]) => (new Set(words).size === 1 ? words[0] : sp));
    const tried = (o) => !!this._already(o, o, this.dict.keysFor(o).keys);
    const fresh = opts.filter((o) => !tried(o));
    // o mesmo typo de novo, depois de uma correção: oferece as outras grafias
    if (this.guesses.some((g) => g.corrected && g.input === input)) {
      return { kind: "ambiguous", input, options: fresh.slice(0, 4), retry: true };
    }
    if (opts.length === 1) {
      const used = opts[0];
      return this._already(input, used, this.dict.keysFor(used).keys) || { kind: "corrected", input, used };
    }
    // empate entre uma palavra do artigo (nomes próprios, em geral) e palavras do dicionário: fica com a do artigo
    const inArticle = fresh.filter((o) => top.some((c) => c.inArticle && unacc(c.word) === unacc(o)));
    if (inArticle.length === 1) return { kind: "corrected", input, used: inArticle[0] };
    if (!fresh.length) return this._already(input, opts[0], this.dict.keysFor(opts[0]).keys);
    return { kind: "ambiguous", input, options: fresh.slice(0, 4) };
  }

  // Chute que não acrescenta nada: palavra já revelada de graça, já chutada,
  // ou contida num chute anterior (pai depois de pais, vi depois de ver).
  _already(input, used, keys) {
    const ks = new Set(keys);
    const prev = this.guesses.find((g) => g.used === used || (g.input === input && !g.corrected) || keys.every((k) => g.keys.includes(k)));
    if (prev) return { kind: "repeat", input, guess: prev };
    const matches = this.matchesFor(keys);
    if (matches.length && matches.every((t) => t.free)) return { kind: "free", input };
    if (matches.length && matches.every((t) => t.revealed)) {
      const by = this.guesses.find((g) => g.keys.some((k) => ks.has(k))) ||
                 this.guesses.find((g) => this.matchesFor(g.keys).some((t) => matches.includes(t)));
      if (by) return { kind: "repeat", input, guess: by };
    }
    return null;
  }

  // Aplica um chute já resolvido (palavra final `used`).
  apply(input, used, hint = false) {
    const { keys } = this.dict.keysFor(used);
    const matches = this.matchesFor(keys);
    const newly = matches.filter((t) => !t.revealed);
    matches.forEach((t) => (t.revealed = true));
    const g = { input, used, keys, count: matches.length, newly: newly.length, corrected: input !== used, hint };
    this.guesses.push(g);
    return g;
  }

  giveUp() {
    this.gaveUp = true;
  }

  serialize() {
    return { guesses: this.guesses.map((g) => (g.hint ? [g.input, g.used, 1] : [g.input, g.used])), gaveUp: this.gaveUp };
  }

  restore(state) {
    for (const [input, used, hint] of state.guesses || []) this.apply(input, used, !!hint);
    this.gaveUp = !!state.gaveUp;
  }
}

function levenshteinCheap(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  if (a === b) return 0;
  return distance(a, b, max);
}
