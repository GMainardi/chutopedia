import { Dictionary } from "./words.js";
import { fetchArticle } from "./article.js";
import { Game } from "./game.js";

const $ = (id) => document.getElementById(id);
const els = {
  article: $("article"), form: $("guess-form"), input: $("guess"), btn: $("guess-btn"),
  feedback: $("feedback"), choices: $("choices"), count: $("count"), hits: $("hits"),
  guesses: $("guesses"), giveUp: $("give-up"), newRandom: $("new-random"), dateLabel: $("date-label"),
  share: $("share"), hint: $("hint"), hints: $("hints"), hintsWrap: $("hints-wrap"),
  nav: $("nav"), navWord: $("nav-word"), navPos: $("nav-pos"), navUp: $("nav-up"), navDown: $("nav-down"), navClose: $("nav-close"),
  hideMiss: $("hide-miss"), confirm: $("confirm"), confirmYes: $("confirm-yes"), confirmNo: $("confirm-no"),
};

const MIN_WORDS = 300;
const STORE = "chutepedia:";

let dict, stop, articles, game, mode, storeKey;
let selected = null; // {guess, idx, matches}
let lastHit = null;   // último chute que revelou algo, para pular até ele
let loadToken = 0;

// ---------- utilidades ----------
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function hash(s) {
  let h = 2166136261;
  for (const c of s) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const load = (k, def = null) => { try { return JSON.parse(localStorage.getItem(STORE + k)) ?? def; } catch { return def; } };
const save = (k, v) => localStorage.setItem(STORE + k, JSON.stringify(v));
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function setFeedback(html) { els.feedback.innerHTML = html; }
function setEnabled(on) {
  els.input.disabled = els.btn.disabled = els.giveUp.disabled = els.hint.disabled = !on;
  if (on) els.input.focus({ preventScroll: true });
}

// ---------- carregamento ----------
async function init() {
  setLoading("Carregando dicionário…");
  [dict, stop, articles] = await Promise.all([
    Dictionary.load("data/dict.txt", "data/families.txt"),
    fetch("data/stopwords.json").then((r) => r.json()).then((s) => ({ gramaticais: new Set(s.gramaticais), genericas: new Set(s.genericas) })),
    fetch("data/articles.json").then((r) => r.json()),
  ]);
  els.hideMiss.checked = !!load("esconderErros", false);
  els.guesses.classList.toggle("hide-miss", els.hideMiss.checked);
  window.addEventListener("hashchange", start);
  start();
}

function setLoading(msg, error = false) {
  els.article.innerHTML = `<p class="${error ? "error" : "loading"}">${esc(msg)}</p>`;
}

async function start() {
  const shared = location.hash.match(/^#artigo\/(\d+)$/);
  mode = shared ? "artigo" : location.hash === "#aleatorio" ? "aleatorio" : "diario";
  document.querySelectorAll(".modes a").forEach((a) => a.classList.toggle("active", a.dataset.mode === mode));
  els.newRandom.hidden = mode !== "aleatorio";
  els.dateLabel.textContent = mode === "diario" ? todayStr().split("-").reverse().join("/") : mode === "artigo" ? "artigo compartilhado" : "";

  if (mode === "artigo") {
    // link compartilhado: o artigo vem pelo id da página, sem mostrar o título
    const id = Number(shared[1]);
    storeKey = "artigo:" + id;
    await openArticle(load(storeKey) || { title: id });
  } else if (mode === "diario") {
    storeKey = "diario:" + todayStr();
    const saved = load(storeKey);
    const base = hash(todayStr());
    await openArticle(saved, (attempt) => articles[(base + attempt) % articles.length]);
  } else {
    storeKey = "aleatorio";
    await openArticle(load(storeKey), () => pickRandom());
  }
}

function pickRandom() {
  const recent = new Set(load("recentes", []));
  let t;
  for (let i = 0; i < 50; i++) {
    t = articles[Math.floor(Math.random() * articles.length)];
    if (!recent.has(t)) break;
  }
  return t;
}

async function openArticle(saved, pick) {
  const my = ++loadToken;
  setEnabled(false);
  els.share.disabled = true;
  resetPanel();
  setLoading("Buscando artigo…");
  try {
    let article, title;
    if (saved && saved.title) {
      article = await fetchArticle(saved.title);
      title = saved.title;
    } else {
      for (let attempt = 0; attempt < 8; attempt++) {
        title = pick(attempt);
        try {
          const a = await fetchArticle(title);
          const g = new Game(a, dict, stop);
          if (a.words >= MIN_WORDS && g.titleTokens.some((t) => t.w && !t.revealed)) { article = a; break; }
        } catch (e) { console.warn(title, e); }
      }
      if (!article) throw new Error("Não achei um artigo jogável. Tenta de novo.");
    }
    if (my !== loadToken) return;
    game = new Game(article, dict, stop);
    if (saved && saved.state) game.restore(saved.state);
    persist(title);
    if (mode === "aleatorio") {
      const recent = load("recentes", []).filter((t) => t !== title);
      save("recentes", [title, ...recent].slice(0, 300));
    }
    render();
    updatePanel();
    els.share.disabled = !article.pageid;
    setEnabled(!game.over);
    if (!game.over) setFeedback("Chute uma palavra. Dá pra mandar várias separadas por espaço.");
  } catch (e) {
    if (my !== loadToken) return;
    console.error(e);
    setLoading(e.message || "Erro ao carregar o artigo.", true);
  }
}

function persist(title) {
  save(storeKey, { title: title || game.article.title, state: game.serialize() });
}

// ---------- renderização ----------
function wordEl(t) {
  const span = document.createElement("span");
  span.className = "w";
  t.el = span;
  paintWord(t);
  return span;
}

function paintWord(t) {
  const span = t.el;
  if (t.revealed) {
    span.textContent = t.text;
  } else {
    const len = [...t.text].length;
    span.innerHTML = `<span class="h" data-len="${len}" style="width:calc(${len} * 0.56em + 2px)"></span>`;
  }
}

// palavra + pontuação colada nela (ex.: "palavra," ou "(palavra") não quebram linha entre si
function renderTokens(parent, tokens) {
  let grp = null;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.w) {
      grp = document.createElement("span");
      grp.className = "grp";
      const prev = parent.lastChild;
      if (prev && prev.nodeType === 3) {
        const m = prev.textContent.match(/[^\s]+$/);
        if (m) {
          prev.textContent = prev.textContent.slice(0, -m[0].length);
          grp.append(m[0]);
        }
      }
      grp.append(wordEl(t));
      parent.append(grp);
    } else {
      const m = grp ? t.text.match(/^[^\s]+/) : null;
      if (m && !/[\p{L}\p{N}]/u.test(m[0])) {
        grp.append(m[0]);
        const rest = t.text.slice(m[0].length);
        if (rest) parent.append(document.createTextNode(rest));
      } else parent.append(document.createTextNode(t.text));
      grp = null;
    }
  }
}

function render() {
  const root = els.article;
  root.innerHTML = "";
  root.classList.remove("reveal-all");
  const banner = document.createElement("div");
  banner.id = "banner";
  root.append(banner);
  const h1 = document.createElement("h1");
  renderTokens(h1, game.titleTokens);
  root.append(h1);
  for (const b of game.blocks) {
    const el = document.createElement(b.type === "h" ? `h${Math.min(b.level, 4)}` : "p");
    renderTokens(el, b.tokens);
    root.append(el);
  }
  if (game.over) finish(false);
}

function finish(fresh) {
  for (const t of game.words) {
    if (!t.revealed) { t.el.textContent = t.text; t.el.classList.add(game.won ? "missed" : "missed-lost"); }
  }
  const b = $("banner");
  const link = `<a href="${esc(game.article.url)}" target="_blank" rel="noopener">abrir na Wikipedia</a>`;
  if (game.won) {
    b.className = "banner";
    b.innerHTML = `🎉 Acertaram <b>${esc(game.article.title)}</b> em <b>${game.guessCount}</b> chutes${hintsText()}. ${link}`;
  } else {
    b.className = "banner lost";
    b.innerHTML = `Era <b>${esc(game.article.title)}</b>. ${game.guessCount} chutes${hintsText()} até desistir. ${link}`;
  }
  deselect();
  setEnabled(false);
  if (mode === "aleatorio") els.newRandom.focus({ preventScroll: true });
  if (fresh) window.scrollTo({ top: 0, behavior: "smooth" });
}

function hintsText() {
  const h = game.hintCount;
  return h ? ` e ${h} ${h === 1 ? "dica" : "dicas"}` : "";
}

function resetPanel() {
  els.guesses.innerHTML = "";
  els.choices.hidden = true;
  els.input.value = "";
  setFeedback("");
  selected = null;
  els.nav.hidden = true;
  els.count.textContent = els.hits.textContent = "0";
  els.hintsWrap.hidden = true;
}

function updatePanel() {
  els.count.textContent = game.guessCount;
  els.hits.textContent = game.guesses.filter((g) => g.count > 0 && !g.hint).length;
  els.hints.textContent = game.hintCount;
  els.hintsWrap.hidden = !game.hintCount;
  const plural = (id, n, one, many) => ($(id).textContent = n === 1 ? one : many);
  plural("count-l", game.guessCount, "chute", "chutes");
  plural("hits-l", Number(els.hits.textContent), "acerto", "acertos");
  plural("hints-l", game.hintCount, "dica", "dicas");
  els.guesses.innerHTML = "";
  game.guesses.forEach((g, i) => {
    const li = document.createElement("li");
    li.classList.add(g.count ? "hit" : "zero");
    if (selected && selected.guess === g) li.classList.add("sel");
    const from = g.corrected ? `<span class="from">${esc(g.input)}</span>` : "";
    const tag = g.hint ? `<span class="tag" title="dica">💡</span>` : "";
    li.innerHTML = `<span class="n">${i + 1}</span><span class="word">${from}${esc(g.used)}${tag}</span><span class="c">${g.count}</span>`;
    if (g.count) li.addEventListener("click", () => (selected && selected.guess === g ? move(1) : select(g)));
    els.guesses.prepend(li);
  });
}

// ---------- destaque ----------
function clearHighlight() {
  document.querySelectorAll(".w.hl, .w.cur").forEach((e) => e.classList.remove("hl", "cur"));
}

// Destaca todas as ocorrências de um chute e mostra o navegador ▲▼.
function select(g, idx = 0) {
  const matches = game.matchesFor(g.keys);
  if (!matches.length) return;
  clearHighlight();
  matches.forEach((t) => t.el.classList.add("hl"));
  selected = { guess: g, idx, matches };
  els.navWord.textContent = g.used;
  els.nav.hidden = false;
  show(idx);
  updatePanel();
}

function show(idx) {
  const n = selected.matches.length;
  selected.idx = ((idx % n) + n) % n;
  document.querySelectorAll(".w.cur").forEach((e) => e.classList.remove("cur"));
  const t = selected.matches[selected.idx];
  t.el.classList.add("cur");
  t.el.scrollIntoView({ block: "center", behavior: "smooth" });
  els.navPos.textContent = `${selected.idx + 1} de ${n}`;
}

function move(d) {
  if (selected) show(selected.idx + d);
  els.input.focus({ preventScroll: true });
}

function deselect() {
  clearHighlight();
  selected = null;
  els.nav.hidden = true;
  if (game) updatePanel();
}

function flash(tokens) {
  tokens.forEach((t) => {
    t.el.classList.add("new");
    setTimeout(() => t.el.classList.remove("new"), 1800);
  });
}

// ---------- chutes ----------
// Revela o resultado de um chute (ou dica) na tela.
function commit(fn) {
  const before = new Set(game.words.filter((t) => t.revealed));
  const g = fn();
  if (!g) return null;
  const newly = game.words.filter((t) => t.revealed && !before.has(t));
  newly.forEach(paintWord);
  flash(newly);
  if (newly.length) lastHit = g;
  persist();
  updatePanel();
  return g;
}

function applyGuess(input, used) {
  return commit(() => game.apply(input, used));
}

function describe(g) {
  const fix = g.corrected ? `<b>${esc(g.input)}</b> → ` : "";
  if (!g.count) return `<span class="bad">✗ ${fix}<b>${esc(g.used)}</b>: não aparece no artigo.</span>`;
  return `<span class="ok">✓ ${fix}<b>${esc(g.used)}</b>: ${g.count} ${g.count === 1 ? "ocorrência" : "ocorrências"}.</span>`;
}

function handleWord(raw) {
  const r = game.analyze(raw);
  switch (r.kind) {
    case "empty": return "";
    case "free": return `<b>${esc(r.input)}</b> já aparece revelada.`;
    case "repeat":
      select(r.guess);
      return r.guess.used === r.input || r.guess.input === r.input
        ? `<b>${esc(r.input)}</b>: já chutaram.`
        : `<b>${esc(r.input)}</b>: já revelada pelo chute <b>${esc(r.guess.used)}</b>.`;
    case "hit": case "miss": return describe(applyGuess(r.input, r.used));
    case "corrected": return describe(applyGuess(r.input, r.used));
    case "ambiguous": return r;
  }
}

function askChoice(r, rest, msgs) {
  els.choices.innerHTML = r.retry
    ? `<span><b>${esc(r.input)}</b> de novo. ${r.options.length ? "Outra opção:" : "Chutar como está?"}</span>`
    : `<span><b>${esc(r.input)}</b>, você quis dizer:</span>`;
  const done = (used) => {
    els.choices.hidden = true;
    msgs.push(describe(applyGuess(r.input, used)));
    processParts(rest, msgs);
  };
  for (const opt of r.options) {
    const b = document.createElement("button");
    b.textContent = opt;
    b.addEventListener("click", () => done(opt));
    els.choices.append(b);
  }
  const keep = document.createElement("button");
  keep.className = "ghost";
  keep.textContent = `manter "${r.input}"`;
  keep.addEventListener("click", () => done(r.input));
  els.choices.append(keep);
  els.choices.hidden = false;
  els.choices.querySelector("button").focus({ preventScroll: true });
}

function afterGuess() {
  if (game.won) { persist(); finish(true); }
  else els.input.focus({ preventScroll: true });
}

function processParts(parts, msgs = []) {
  if (!msgs.length) lastHit = null;
  while (parts.length && !game.won) {
    const p = parts.shift();
    const m = handleWord(p);
    if (m && typeof m === "object") { // ambíguo: espera a escolha e continua depois
      if (msgs.length) setFeedback(msgs.join("<br>"));
      askChoice(m, parts, msgs);
      return;
    }
    if (m) msgs.push(m);
  }
  if (msgs.length) setFeedback(msgs.slice(-4).join("<br>"));
  if (lastHit && !game.won) select(lastHit, 0); // pula para a 1ª ocorrência
  afterGuess();
}

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!game || game.over || !els.choices.hidden) return;
  const parts = els.input.value.split(/[\s,;]+/).filter(Boolean);
  els.input.value = "";
  processParts(parts);
});

document.addEventListener("keydown", (e) => {
  if (els.confirm.open) return;
  if (e.key === "Escape" && !els.choices.hidden) { // desiste da escolha sem gastar chute
    els.choices.hidden = true;
    els.input.focus({ preventScroll: true });
    return;
  }
  if (e.key === "Escape") deselect();
  if (selected && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
    e.preventDefault();
    move(e.key === "ArrowDown" ? 1 : -1);
  }
});

els.navUp.addEventListener("click", () => move(-1));
els.navDown.addEventListener("click", () => move(1));
els.navClose.addEventListener("click", () => { deselect(); els.input.focus({ preventScroll: true }); });

els.hideMiss.addEventListener("change", () => {
  save("esconderErros", els.hideMiss.checked);
  els.guesses.classList.toggle("hide-miss", els.hideMiss.checked);
  els.input.focus({ preventScroll: true });
});

els.hint.addEventListener("click", () => {
  if (!game || game.over) return;
  const g = commit(() => game.hint());
  if (!g) {
    setFeedback("Sem dica: todas as palavras fora do título já apareceram.");
  } else {
    setFeedback(`<span class="ok">💡 Dica: <b>${esc(g.used)}</b>, ${g.count} ${g.count === 1 ? "ocorrência" : "ocorrências"}.</span>`);
    select(g, 0);
  }
  els.input.focus({ preventScroll: true });
});

els.share.addEventListener("click", async () => {
  if (!game || !game.article.pageid) return;
  const url = location.origin + location.pathname + "#artigo/" + game.article.pageid;
  let copied = false;
  try { await navigator.clipboard.writeText(url); copied = true; } catch {}
  setFeedback(`${copied ? "Link copiado" : "Copie o link"}: <code class="share-url">${esc(url)}</code>`);
  if (!game.over) els.input.focus({ preventScroll: true });
});

els.giveUp.addEventListener("click", () => {
  if (!game || game.over) return;
  els.confirm.showModal();
  els.confirmNo.focus();
});
els.confirmNo.addEventListener("click", () => {
  els.confirm.close();
  els.input.focus({ preventScroll: true });
});
els.confirmYes.addEventListener("click", () => {
  els.confirm.close();
  game.giveUp();
  persist();
  finish(true);
});

els.newRandom.addEventListener("click", () => {
  localStorage.removeItem(STORE + "aleatorio");
  start();
});

init().catch((e) => { console.error(e); setLoading(e.message || "Erro ao iniciar.", true); });
