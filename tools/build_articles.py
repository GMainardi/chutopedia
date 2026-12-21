"""Filtra os candidatos de fetch_articles.py e gera data/articles.json.

Uso:
    python3 tools/fetch_articles.py candidatos.json   # demora: consulta a Wikipedia
    python3 tools/build_articles.py candidatos.json

Critérios: artigo com selo (destacado/bom) ou entre os mais vistos, tamanho mínimo,
sem listas/datas, e com pelo menos uma palavra a descobrir no título.
"""
import json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIN_BYTES = 15000

stop = json.load(open(ROOT / "data/stopwords.json", encoding="utf-8"))
gram = set(stop["gramaticais"])

BAD = re.compile(r"^(lista d|listas d|anexo:|\d+$|\d+ de \w+$|\w+ de \d+$|morte d|mortes em|óbitos em|morte e funeral|assassinato d|desambigua|\d{4} (na|no|em) )", re.I)

def playable(title):
    main = re.sub(r"\s*\([^)]*\)\s*$", "", title)
    words = re.findall(r"[^\W\d_]+", main)
    return any(w.lower() not in gram for w in words)

cands = json.load(open(sys.argv[1], encoding="utf-8"))
keep = sorted({c["title"] for c in cands if c["len"] >= MIN_BYTES and not BAD.search(c["title"]) and playable(c["title"])})
json.dump(keep, open(ROOT / "data/articles.json", "w", encoding="utf-8"), ensure_ascii=False, indent=0)
src = {}
for c in cands:
    if c["title"] in keep: src[c["src"]] = src.get(c["src"], 0) + 1
print(f"{len(cands)} candidatos -> {len(keep)} artigos ({src})")
