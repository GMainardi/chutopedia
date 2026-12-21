"""Gera data/dict.txt e data/stopwords.json.

Uso: python3 tools/build_dict.py lemmatization-pt.txt
(lemmatization-pt.txt: https://github.com/michmech/lemmatization-lists, licença ODbL)

dict.txt: uma linha por forma, ordenada pela forma sem acento:
    sem_acento[\tforma_com_acento[\tchave]]
campos vazios/omitidos = iguais ao sem_acento. A "chave" é o lema sem acento:
duas palavras são a mesma coisa no jogo quando têm a mesma chave.
"""
import json, re, sys, unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

def unacc(s):
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")

WORD = re.compile(r"^[a-zà-öø-ÿ]+$")

def load_lemmas(path):
    cands = defaultdict(set)
    nforms = defaultdict(int)
    for line in open(path, encoding="utf-8-sig"):
        parts = line.rstrip("\r\n").split("\t")
        if len(parts) != 2: continue
        lemma, form = parts[0].lower(), parts[1].lower()
        if not WORD.match(lemma) or not WORD.match(form): continue
        cands[form].add(lemma)
        nforms[lemma] += 1
    for lemma in list(nforms):
        cands[lemma].add(lemma)
    return cands, nforms

def choose(form, c, nforms):
    if len(c) == 1:
        return next(iter(c))
    is_verb = lambda l: nforms.get(l, 0) > 25
    # prefere substantivo/adjetivo a verbo (parte -> parte, não partir), a menos que a própria forma seja um verbo
    if not is_verb(form):
        nv = {l for l in c if not is_verb(l)}
        if nv: c = nv
    if len(c) == 1:
        return next(iter(c))
    # feminino -> masculino (nova -> novo, americanas -> americano)
    base = form[:-1] if form.endswith("s") else form
    if base.endswith("a"):
        masc = base[:-1] + "o"
        if masc in c: return masc
    if form in c: return form
    def lcp(a, b):
        n = 0
        while n < min(len(a), len(b)) and a[n] == b[n]: n += 1
        return n
    return sorted(c, key=lambda l: (-lcp(form, l), len(l), l))[0]

def gent_forms(g):
    f = [g]
    if g.endswith("ês"): s = g[:-2]; f += [s + "esa", s + "eses", s + "esas"]
    elif g.endswith("ão"): s = g[:-2]; f += [s + "ã", s + "ãs", s + "ães", s + "ãos", s + "ões"]
    elif g.endswith("ol"): s = g[:-2]; f += [s + "ola", s + "óis", s + "olas"]
    elif g.endswith("eu"): s = g[:-2]; f += [s + "eia", s + "eus", s + "eias"]
    elif g.endswith("o"): s = g[:-1]; f += [s + "a", s + "os", s + "as"]
    elif g[-1] in "aeiu": f += [g + "s"]
    else: f += [g + "es"]
    return f

def main():
    cands, nforms = load_lemmas(sys.argv[1])
    key = {form: unacc(choose(form, c, nforms)) for form, c in cands.items()}

    # grafia brasileira: a lista é do português europeu pré-acordo (projecto, direcção,
    # óptimo). Gera a forma sem a consoante muda, com o mesmo lema, se ela ainda não existir.
    for form in list(key):
        br = re.sub(r"c(?=[çt])|p(?=[çt])", "", form)
        if br != form and br not in key and len(br) > 3:
            key[br] = key[form]

    # gentílicos: lugar e gentílico (todas as flexões) ganham a mesma chave
    for line in open(ROOT / "tools/gentilicos.tsv", encoding="utf-8"):
        if not line.strip() or line.startswith("#"): continue
        places, gents = line.rstrip("\n").split("\t")
        places = places.split(","); gents = gents.split(",")
        k = unacc(places[0])
        for p in places: key[p] = k
        for g in gents:
            for f in gent_forms(g): key[f] = k

    # stop words
    sec, words = None, defaultdict(list)
    for line in open(ROOT / "tools/stopwords.txt", encoding="utf-8"):
        line = line.split("#")[0].strip()
        if not line: continue
        m = re.match(r"^\[(\w+)\]$", line)
        if m: sec = m.group(1); continue
        words[sec] += line.lower().split()
    gram = set(words["gramaticais"])
    aux = {unacc(w) for w in words["auxiliares"]}
    gen_keys = {unacc(w) for w in words["genericas"]}
    aux_exc = set(words["auxiliares_excecoes"])
    gen = set(aux_exc - {"i"})
    for form, c in cands.items():
        if form in aux_exc: continue
        if any(unacc(l) in aux for l in c):
            gram.add(form)
        if key.get(form) in gen_keys:
            gen.add(form)
    gen |= {w for w in words["genericas"]}
    gen -= gram
    for w in gram | gen: key.setdefault(w, unacc(w))

    rows = []
    for form, k in key.items():
        u = unacc(form)
        row = u
        if form != u or k != u: row += "\t" + (form if form != u else "")
        if k != u: row += "\t" + k
        rows.append((u, form, row))
    rows.sort()
    (ROOT / "data/dict.txt").write_text("\n".join(r[2] for r in rows) + "\n", encoding="utf-8")
    json.dump({"gramaticais": sorted(gram), "genericas": sorted(gen)},
              open(ROOT / "data/stopwords.json", "w", encoding="utf-8"), ensure_ascii=False)
    print(f"{len(rows)} formas, {len(gram)} gramaticais, {len(gen)} genéricas")

if __name__ == "__main__":
    main()
