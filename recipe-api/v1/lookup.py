import json
from pathlib import Path
import re
import sys
ROOT=Path(__file__).resolve().parent
def rows(p):
    with (ROOT/p).open(encoding="utf-8") as f:
        for line in f: yield json.loads(line)
def record(kind,n):
    if n<=0: raise ValueError("ID must be positive")
    b,i=divmod(n-1,512)
    v=next(x for j,x in enumerate(rows(f"{kind}/{b//16}/{b}.jsonl")) if j==i)
    assert v[0]==n
    return v
def norm(q):
    return " ".join(re.sub("\u00a7.","",q).lower().replace("\u0451","\u0435").split())
def search(q):
    q=norm(q)
    if not q: raise ValueError("empty search")
    for a,z,p in rows("names/directory.jsonl"):
        if z>=q and a<=q+chr(0x10ffff):
            for key,aid in rows(p):
                if key.startswith(q): yield [key,aid]
def recipe(n):
    r=record("recipes",n)
    return {"recipe":r,"map":next(x for x in rows("maps.jsonl") if x[0]==r[1]),"conditions":record("conditions",r[6]) if r[6] else None,"materials":{a:record("materials",a) for a in sorted({v[0] for slot in r[7] for v in slot[3] if v is not None})}}
if __name__=="__main__":
    cmd,arg=sys.argv[1:3]
    if cmd=="search": result=list(search(arg))
    elif cmd=="material": result=record("materials",int(arg))
    elif cmd=="recipe": result=recipe(int(arg))
    else: raise SystemExit("lookup.py search|material|recipe VALUE")
    print(json.dumps(result,ensure_ascii=True))

