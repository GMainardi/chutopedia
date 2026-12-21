"""Gera data/dict.txt, data/families.txt e data/stopwords.json.

Precisa do stemmer Snowball: pip install snowballstemmer

Uso: python3 tools/build_dict.py lemmatization-pt.txt [formas_br.tsv frequencias.txt]
- lemmatization-pt.txt: https://github.com/michmech/lemmatization-lists (ODbL), português europeu
- formas_br.tsv: saída de tools/expand_hunspell.py (dicionário pt_BR do LibreOffice)
- frequencias.txt: https://github.com/hermitdave/FrequencyWords pt_br_full.txt (CC BY-SA 4.0)
As palavras brasileiras que faltam na lista europeia entram se estiverem no pt_BR do
LibreOffice e aparecerem pelo menos MIN_FREQ vezes nas legendas (evita palavras raríssimas).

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

MIN_FREQ = 3

def choose(form, c, nforms):
    """Lema(s) de uma forma. Várias quando a forma é de mais de um verbo (vi: ver/vir)."""
    if len(c) == 1:
        return [next(iter(c))]
    return _choose(form, c, nforms)

def _choose(form, c, nforms):
    is_verb = lambda l: nforms.get(l, 0) > 25
    # prefere substantivo/adjetivo a verbo (parte -> parte, não partir), a menos que a própria forma seja um verbo
    if not is_verb(form):
        nv = {l for l in c if not is_verb(l)}
        if nv: c = nv
    if len(c) == 1:
        return [next(iter(c))]
    if form not in c and all(is_verb(l) for l in c):
        return sorted(c)
    # feminino -> masculino (nova -> novo, americanas -> americano)
    base = form[:-1] if form.endswith("s") else form
    if base.endswith("a"):
        masc = base[:-1] + "o"
        if masc in c: return [masc]
    if form in c: return [form]
    def lcp(a, b):
        n = 0
        while n < min(len(a), len(b)) and a[n] == b[n]: n += 1
        return n
    return [sorted(c, key=lambda l: (-lcp(form, l), len(l), l))[0]]

def build_families(lemmas):
    """lema -> id da família (só famílias com 2+ lemas). Regras em tools/familias.txt."""
    import snowballstemmer
    st = snowballstemmer.stemmer("portuguese")
    sec, conf = None, defaultdict(list)
    for line in open(ROOT / "tools/familias.txt", encoding="utf-8"):
        line = line.split("#")[0].strip()
        if not line: continue
        m = re.match(r"^\[(\w+)\]$", line)
        if m: sec = m.group(1); continue
        conf[sec].append(line.split())
    allow4 = {w for l in conf["permitir4"] for w in l}
    block = {w for l in conf["bloquear"] for w in l}

    parent = {}
    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    def union(a, b):
        parent[find(a)] = find(b)

    for lem in lemmas:
        stem = st.stemWord(lem)
        n = len(stem)
        if stem in block or n <= 3 or (n == 4 and stem not in allow4): continue
        union(lem, "~" + stem)
    for group in conf["juntar"]:
        for w in group[1:]: union(w, group[0])

    members = defaultdict(list)
    for lem in lemmas:
        if lem in parent: members[find(lem)].append(lem)
    fam = {}
    for root, ls in members.items():
        if len(ls) < 2: continue
        fid = "~" + min(ls, key=len)
        for l in ls: fam[l] = fid
    return fam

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
    # chave: lema(s) sem acento, separados por vírgula
    key = {form: ",".join(sorted({unacc(l) for l in choose(form, c, nforms)})) for form, c in cands.items()}

    # grafia brasileira: a lista é do português europeu pré-acordo (projecto, direcção,
    # óptimo). Gera a forma sem a consoante muda, com o mesmo lema, se ela ainda não existir.
    for form in list(key):
        br = re.sub(r"c(?=[çt])|p(?=[çt])", "", form)
        if br != form and br not in key and len(br) > 3:
            key[br] = key[form]

    # palavras brasileiras que faltam (renomada, junina, futebolista...)
    if len(sys.argv) > 3:
        freq = {}
        for line in open(sys.argv[3], encoding="utf-8"):
            w, _, n = line.rstrip("\n").rpartition(" ")
            if n.isdigit() and int(n) >= MIN_FREQ: freq[w] = int(n)
        added = 0
        for line in open(sys.argv[2], encoding="utf-8"):
            form, root = line.rstrip("\n").split("\t")
            if "-" in form or form in key or form not in freq or not WORD.match(form): continue
            key[form] = key.get(root) or unacc(root)
            added += 1
        print(f"{added} formas brasileiras acrescentadas")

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
        if any(k in gen_keys for k in key.get(form, "").split(",")):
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
    lemmas = {k for v in key.values() for k in v.split(",")} | {w for l in open(ROOT / "tools/familias.txt", encoding="utf-8") if not l.startswith(("#", "[")) for w in l.split()}
    fam = build_families(lemmas)
    (ROOT / "data/families.txt").write_text("".join(f"{l}\t{f}\n" for l, f in sorted(fam.items())), encoding="utf-8")
    print(f"{len(fam)} lemas em {len(set(fam.values()))} famílias")
    json.dump({"gramaticais": sorted(gram), "genericas": sorted(gen)},
              open(ROOT / "data/stopwords.json", "w", encoding="utf-8"), ensure_ascii=False)
    print(f"{len(rows)} formas, {len(gram)} gramaticais, {len(gen)} genéricas")

if __name__ == "__main__":
    main()
