"""Expande o dicionário Hunspell pt_BR (LibreOffice/VERO) em "forma<TAB>palavra base".

Uso: python3 tools/expand_hunspell.py pt_BR.dic pt_BR.aff saida.tsv
Fonte: https://github.com/LibreOffice/dictionaries/tree/master/pt_BR (LGPLv3 / MPL)

Suporta o que o pt_BR usa: FLAG UTF-8, SFX com condição e um nível de flags de
continuação. Prefixos ficam desligados (WITH_PREFIXES): multiplicam o tamanho por ~10.
"""
import re, sys

# Prefixos (re-, des-, in-...) multiplicam a lista por ~10 e quase só geram palavras raras.
WITH_PREFIXES = False


def load_aff(path):
    rules = {}  # flag -> {"kind", "cross", "rules": [(strip, add, contflags, regex)]}
    lines = open(path, encoding="utf-8-sig").read().splitlines()
    i = 0
    while i < len(lines):
        p = lines[i].split()
        if len(p) >= 4 and p[0] in ("SFX", "PFX") and p[2] in ("Y", "N") and p[3].isdigit():
            kind, flag, cross, n = p[0], p[1], p[2] == "Y", int(p[3])
            rs = []
            for j in range(1, n + 1):
                q = lines[i + j].split()
                strip = "" if q[2] == "0" else q[2]
                add, _, cont = q[3].partition("/")
                add = "" if add == "0" else add
                cond = q[4] if len(q) > 4 else "."
                rx = re.compile((cond + "$") if kind == "SFX" else ("^" + cond))
                rs.append((strip, add, cont, rx))
            rules[flag] = {"kind": kind, "cross": cross, "rules": rs}
            i += n + 1
        else:
            i += 1
    return rules


def apply(word, flag, rules):
    r = rules.get(flag)
    if not r: return []
    out = []
    for strip, add, cont, rx in r["rules"]:
        if not rx.search(word): continue
        if r["kind"] == "SFX":
            if strip and not word.endswith(strip): continue
            out.append((word[: len(word) - len(strip)] + add, cont))
        else:
            if strip and not word.startswith(strip): continue
            out.append((add + word[len(strip):], cont))
    return out


def main():
    dic, aff, out = sys.argv[1:4]
    rules = load_aff(aff)
    pairs = set()
    lines = open(dic, encoding="utf-8-sig").read().splitlines()[1:]
    for line in lines:
        word, _, flags = line.split("\t")[0].partition("/")
        if not word or " " in word: continue
        root = word.lower()
        pairs.add((root, root))
        sfx = [f for f in flags if rules.get(f, {}).get("kind") == "SFX"]
        pfx = [f for f in flags if rules.get(f, {}).get("kind") == "PFX"]
        suffixed = []
        for f in sfx:
            for w, cont in apply(word, f, rules):
                suffixed.append((w, f))
                pairs.add((w.lower(), root))
                for f2 in cont:  # continuação (sufixo sobre sufixo)
                    for w2, _ in apply(w, f2, rules):
                        pairs.add((w2.lower(), root))
        for f in (pfx if WITH_PREFIXES else []):
            for w, _ in apply(word, f, rules):
                proot = w.lower()
                pairs.add((proot, proot))
                if rules[f]["cross"]:
                    for sw, sf in suffixed:
                        if rules[sf]["cross"]:
                            for w2, _ in apply(sw, f, rules):
                                pairs.add((w2.lower(), proot))
    with open(out, "w", encoding="utf-8") as fh:
        for form, root in sorted(pairs):
            fh.write(f"{form}\t{root}\n")
    print(len(pairs), "formas")


if __name__ == "__main__":
    main()
