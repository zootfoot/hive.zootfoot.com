import os, sys, requests, re, json, hashlib
from sources.wiki import root, write, now

if __name__=='__main__':
    url=sys.argv[1] if len(sys.argv)>1 else os.environ.get('COMBOS_SOURCE_URL')
    if not url:
        raise SystemExit('Usage: python -m sources.combos <source_url> (or set COMBOS_SOURCE_URL)')
    r=requests.get(url,timeout=45)
    r.raise_for_status()
    data=dict(fetched=now(), html_sha256=hashlib.sha256(r.content).hexdigest())
    for key in ['COMBOS','BEES','BEEQUIPS','FR_COMBOS']:
        start=re.search(r'const\s+'+key+r'\s*=\s*',r.text).end()
        data[key.lower()]=json.JSONDecoder().raw_decode(r.text[start:])[0]
    for c in data['combos']:
        if isinstance(c.get('name'),str):
            c['name']=c['name'].strip('"')
        c.setdefault('mutation',None)
    write(root/'combos.json',data)
