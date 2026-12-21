import json, sys, time, urllib.request, urllib.parse
UA = {"User-Agent": "ArtigoGameBuilder/0.1 (personal project)"}
API = "https://pt.wikipedia.org/w/api.php"
OUT = sys.argv[1]

def get(url, params=None):
    if params: url += "?" + urllib.parse.urlencode(params)
    for i in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                return json.load(r)
        except Exception as e:
            print("retry", e, file=sys.stderr); time.sleep(10 + i * 15)
    raise SystemExit("failed " + url)

titles = {}  # title -> source
for cat in ["Categoria:!Artigos destacados", "Categoria:!Artigos bons"]:
    p = {"action": "query", "list": "categorymembers", "cmtitle": cat, "cmlimit": "500", "cmnamespace": "0", "format": "json"}
    while True:
        d = get(API, p)
        for m in d["query"]["categorymembers"]:
            titles.setdefault(m["title"], "qualidade")
        if "continue" not in d: break
        p.update(d["continue"])
print("quality:", len(titles), file=sys.stderr)

for y in (2025, 2026):
    for mth in range(1, 13):
        if (y, mth) > (2026, 11): break
        time.sleep(3)
        d = get(f"https://wikimedia.org/api/rest_v1/metrics/pageviews/top/pt.wikipedia/all-access/{y}/{mth:02d}/all-days")
        for a in d["items"][0]["articles"]:
            t = a["article"].replace("_", " ")
            if ":" in t and t.split(":")[0] in ("Especial", "Wikipédia", "Ficheiro", "Predefinição", "Categoria", "Ajuda", "Portal", "Usuário(a)", "Discussão"): continue
            titles.setdefault(t, "popular")
print("total candidates:", len(titles), file=sys.stderr)

# resolve redirects, lengths, disambiguation
info = {}
tl = list(titles)
for i in range(0, len(tl), 50):
    batch = tl[i:i+50]
    d = get(API, {"action": "query", "titles": "|".join(batch), "prop": "info|pageprops", "ppprop": "disambiguation", "redirects": "1", "format": "json", "formatversion": "2"})
    redir = {r["from"]: r["to"] for r in d["query"].get("redirects", [])}
    norm = {r["from"]: r["to"] for r in d["query"].get("normalized", [])}
    pages = {p["title"]: p for p in d["query"]["pages"]}
    for t in batch:
        tt = norm.get(t, t); tt = redir.get(tt, tt)
        p = pages.get(tt)
        if not p or p.get("missing") or p.get("ns") != 0: continue
        if "pageprops" in p and "disambiguation" in p["pageprops"]: continue
        src = titles[t]
        if tt in info and info[tt]["src"] == "qualidade": continue
        info[tt] = {"title": tt, "len": p["length"], "src": src}
    if i % 1000 == 0: print(i, file=sys.stderr)
json.dump(list(info.values()), open(OUT, "w"), ensure_ascii=False)
print("resolved:", len(info), file=sys.stderr)
