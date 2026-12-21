// Busca um artigo na Wikipedia e extrai só o texto corrido com os subtítulos.

const API = "https://pt.wikipedia.org/w/api.php";
const MAX_WORDS = 2500; // a partir daqui, para no fim da seção
const HARD_MAX_WORDS = 4000;

const REMOVE = [
  ".mw-editsection", "sup", ".reference", ".mw-ref", ".noprint", ".metadata", ".hatnote",
  ".dablink", ".ambox", ".navbox", ".navbox-styles", ".infobox", "table", "figure", ".thumb",
  ".gallery", "style", "script", "link", ".mw-empty-elt", ".reflist", ".references",
  ".mbox-small", ".sistersitebox", ".geo", "#coordinates", ".mw-kartographer-maplink",
  ".mwe-math-element", ".shortdescription", ".plainlinks.noprint", "audio", "video",
  ".mw-cite-backlink", ".citation-needed", ".IPA", "[role=note]",
].join(",");

const END_SECTIONS = /^(refer[êe]ncias|notas|notas e refer[êe]ncias|refer[êe]ncias e notas|ver tamb[ée]m|liga[çc][õo]es externas|bibliografia|leitura adicional|leituras adicionais|fontes|cita[çc][õo]es|galeria|outras leituras|bibliografia adicional)$/i;

function clean(text) {
  return text.replace(/\[[^\]]*\]/g, "").replace(/\s+/g, " ").trim();
}

function countWords(s) {
  return (s.match(/[\p{L}\p{N}]+/gu) || []).length;
}

export function gameTitle(title) {
  // "Mercúrio (planeta)" -> "Mercúrio"
  return title.replace(/\s*\([^)]*\)\s*$/, "").trim() || title;
}

// `ref` é o título ou o id da página (número), usado nos links compartilhados
export async function fetchArticle(ref) {
  const params = new URLSearchParams({
    action: "parse", ...(typeof ref === "number" ? { pageid: String(ref) } : { page: ref }), prop: "text|displaytitle", redirects: "1",
    format: "json", formatversion: "2", origin: "*",
    disableeditsection: "1", disabletoc: "1", disablelimitreport: "1",
  });
  const r = await fetch(`${API}?${params}`);
  if (!r.ok) throw new Error(`Wikipedia respondeu ${r.status}`);
  const d = await r.json();
  if (d.error) throw new Error(d.error.info || "Erro da Wikipedia");

  const doc = new DOMParser().parseFromString(d.parse.text, "text/html");
  const root = doc.querySelector(".mw-parser-output") || doc.body;
  root.querySelectorAll(REMOVE).forEach((el) => el.remove());

  const blocks = [];
  let words = 0;
  for (const el of root.children) {
    const h = el.matches("h2,h3,h4") ? el : el.matches(".mw-heading") ? el.querySelector("h2,h3,h4") : null;
    if (h) {
      const text = clean(h.textContent);
      if (END_SECTIONS.test(text)) break;
      if (words >= MAX_WORDS) break;
      blocks.push({ type: "h", level: Number(h.tagName[1]), text });
      continue;
    }
    let paras = [];
    if (el.matches("p")) paras = [el];
    else if (el.matches("blockquote, div.quotebox")) paras = [...el.querySelectorAll("p")].length ? [...el.querySelectorAll("p")] : [el];
    for (const p of paras) {
      const text = clean(p.textContent);
      if (!text || countWords(text) < 3) continue;
      words += countWords(text);
      blocks.push({ type: "p", text });
    }
    if (words >= HARD_MAX_WORDS) break;
  }

  // tira subtítulos que ficaram sem texto (ex.: seções que eram só listas ou tabelas)
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.type === "h") {
      const next = blocks.slice(i + 1).find((x) => x.type === "p" || x.level <= b.level);
      if (!next || next.type === "h") continue;
    }
    out.push(b);
  }

  const realTitle = d.parse.title;
  return {
    title: realTitle,
    pageid: d.parse.pageid,
    url: "https://pt.wikipedia.org/wiki/" + encodeURIComponent(realTitle.replace(/ /g, "_")),
    blocks: out,
    words,
  };
}
