"""Filtra os candidatos de fetch_articles.py e gera data/articles.json.

Uso:
    python3 tools/fetch_articles.py candidatos.json     # demora: consulta a Wikipedia
    python3 tools/classify_articles.py candidatos.json  # tipo e fama pelo Wikidata
    python3 tools/build_articles.py candidatos.json

Critérios: artigo com selo (destacado/bom) ou entre os mais vistos, tamanho mínimo,
sem listas/datas, com pelo menos uma palavra a descobrir no título e conhecido o
bastante. "Fama" = em quantas línguas a Wikipedia tem o artigo.
Pessoas, músicas/álbuns, filmes/séries/jogos e times/bandas/empresas só entram
se forem MUITO conhecidos; cada tipo tem seu corte em FAMA (escalas diferentes:
a música mais famosa tem ~80 línguas, um presidente americano ~280).
"""
import json, re, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIN_BYTES = 15000
FAMA = {"pessoa": 130, "musica": 60, "midia": 90, "grupo": 100, None: 35}

stop = json.load(open(ROOT / "data/stopwords.json", encoding="utf-8"))
gram = set(stop["gramaticais"])

BAD = re.compile(r"^(lista d|listas d|anexo:|\d+$|\d+ de \w+$|\w+ de \d+$|morte d|mortes em|óbitos em|morte e funeral|assassinato d|desambigua|\d{4} (na|no|em) )", re.I)

words_pt = {l.split("\t", 1)[0].rstrip("\n") for l in open(ROOT / "data/dict.txt", encoding="utf-8")}

def unacc(s):
    return "".join(ch for ch in unicodedata.normalize("NFD", s) if unicodedata.category(ch) != "Mn")

def scientific(title):
    # "Panthera onca", "Hirundo rustica": nome científico em vez do nome popular
    if not re.match(r"^[A-Z][a-z]+ [a-z]+( [a-z]+)?$", title): return False
    first, second = title.lower().split()[:2]
    latin_second = re.search(r"(us|um|is|i|ae|or|ica|ata|ensis)$", second) and unacc(second) not in words_pt
    return unacc(first) not in words_pt or bool(latin_second)

def playable(title):
    main = re.sub(r"\s*\([^)]*\)\s*$", "", title)
    words = re.findall(r"[^\W\d_]+", main)
    return any(w.lower() not in gram for w in words)

cands = json.load(open(sys.argv[1], encoding="utf-8"))
EXCLUIR = {l.strip() for l in open(ROOT / "tools/excluir.txt", encoding="utf-8") if l.strip() and not l.startswith("#")}

def famous(c):
    return c.get("links", 0) >= FAMA[c.get("tipo")]

keep = sorted({c["title"] for c in cands if c["len"] >= MIN_BYTES and not BAD.search(c["title"])
               and playable(c["title"]) and not scientific(c["title"]) and famous(c)
               and c["title"] not in EXCLUIR})
json.dump(keep, open(ROOT / "data/articles.json", "w", encoding="utf-8"), ensure_ascii=False, indent=0)
tipos = {}
for c in cands:
    if c["title"] in keep: tipos[c.get("tipo") or "outros"] = tipos.get(c.get("tipo") or "outros", 0) + 1
print(f"{len(cands)} candidatos -> {len(keep)} artigos {tipos}")
