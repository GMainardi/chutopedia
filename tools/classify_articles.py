"""Acrescenta a cada candidato o tipo (pelo Wikidata) e em quantas línguas a Wikipedia tem o artigo.

Uso: python3 tools/classify_articles.py candidatos.json
(reescreve o mesmo arquivo com os campos "qid", "links" e "tipo")

tipo: pessoa | musica | midia | grupo | None (o resto: lugares, eventos, conceitos...)
"""
import json, sys, time, urllib.error, urllib.parse, urllib.request

UA = {"User-Agent": "ArtigoGameBuilder/0.1 (personal project)"}
API = "https://pt.wikipedia.org/w/api.php"
SPARQL = "https://query.wikidata.org/sparql"

CLASSES = {
    "pessoa": ["Q5"],
    "musica": ["Q2188189", "Q482994", "Q134556", "Q169930", "Q7366"],
    "midia": ["Q11424", "Q5398426", "Q21191270", "Q15416", "Q7889", "Q95074", "Q1259759", "Q7725310"],
    "grupo": ["Q847017", "Q12973014", "Q215380", "Q4830453", "Q431289", "Q476028", "Q2088357"],
}


def get(url, params, post=False):
    data = urllib.parse.urlencode(params).encode() if post else None
    if not post: url += "?" + urllib.parse.urlencode(params)
    for i in range(20):
        try:
            req = urllib.request.Request(url, data=data, headers={**UA, "Accept": "application/sparql-results+json"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            wait = int(e.headers.get("Retry-After") or 0) or min(60 * (i + 1), 600)
            print("retry", e.code, "esperando", wait, file=sys.stderr); time.sleep(wait)
        except Exception as e:
            print("retry", e, file=sys.stderr); time.sleep(30)
    raise SystemExit("failed " + url)


path = sys.argv[1]
cands = json.load(open(path, encoding="utf-8"))
by_title = {c["title"]: c for c in cands}

titles = [c["title"] for c in cands if "qid" not in c]
for i in range(0, len(titles), 50):
    d = get(API, {"action": "query", "titles": "|".join(titles[i:i + 50]), "prop": "pageprops",
                  "ppprop": "wikibase_item", "format": "json", "formatversion": "2"})
    for p in d["query"]["pages"]:
        if p["title"] in by_title:
            by_title[p["title"]]["qid"] = p.get("pageprops", {}).get("wikibase_item")
    for t in titles[i:i + 50]: by_title[t].setdefault("qid", None)
    if i % 1000 == 0:  # salva o progresso
        json.dump(cands, open(path, "w", encoding="utf-8"), ensure_ascii=False)
        print("qids", i, len(titles), file=sys.stderr)
    time.sleep(1.5)
print("qids ok", file=sys.stderr)

qids = sorted({c["qid"] for c in cands if c.get("qid")})
info = {}  # qid -> {"links": n, "p31": set()}
for i in range(0, len(qids), 300):
    batch = qids[i:i + 300]
    q = f"""SELECT ?item ?links ?p31 WHERE {{
      VALUES ?item {{ {' '.join('wd:' + x for x in batch)} }}
      ?item wikibase:sitelinks ?links .
      OPTIONAL {{ ?item wdt:P31 ?p31 . }}
    }}"""
    d = get(SPARQL, {"query": q, "format": "json"}, post=True)
    for b in d["results"]["bindings"]:
        qid = b["item"]["value"].rsplit("/", 1)[1]
        e = info.setdefault(qid, {"links": int(b["links"]["value"]), "p31": set()})
        if "p31" in b: e["p31"].add(b["p31"]["value"].rsplit("/", 1)[1])
    print("itens", i, file=sys.stderr)
    time.sleep(1)

# classifica cada classe distinta subindo a hierarquia (P279*)
classes = sorted({c for e in info.values() for c in e["p31"]})
class_tipos = {}
values = " ".join(f'(wd:{q} "{t}")' for t, qs in CLASSES.items() for q in qs)
for i in range(0, len(classes), 40):
    batch = classes[i:i + 40]
    q = f"""SELECT ?c ?tipo WHERE {{
      VALUES ?c {{ {' '.join('wd:' + x for x in batch)} }}
      VALUES (?cls ?tipo) {{ {values} }}
      ?c wdt:P279* ?cls .
    }}"""
    d = get(SPARQL, {"query": q, "format": "json"}, post=True)
    for b in d["results"]["bindings"]:
        class_tipos.setdefault(b["c"]["value"].rsplit("/", 1)[1], set()).add(b["tipo"]["value"])
    print("classes", i, len(classes), file=sys.stderr)
    time.sleep(1)
for e in info.values():
    e["tipos"] = set().union(*[class_tipos.get(c, set()) for c in e["p31"]]) if e["p31"] else set()
    if "Q5" in e["p31"]: e["tipos"].add("pessoa")

ORDER = ["pessoa", "musica", "midia", "grupo"]
for c in cands:
    e = info.get(c.get("qid"))
    c["links"] = e["links"] if e else 0
    c["tipo"] = next((t for t in ORDER if e and t in e["tipos"]), None)
json.dump(cands, open(path, "w", encoding="utf-8"), ensure_ascii=False)
print("ok", len(cands), file=sys.stderr)
