import json, time, requests
from pathlib import Path
from datetime import datetime, timezone

root = Path(__file__).resolve().parents[1] / 'data'
root.mkdir(exist_ok=True)
def now():
    return datetime.now(timezone.utc).isoformat()

def write(path, obj):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding='utf8')
    temp.replace(path)

session = requests.Session()
session.headers['User-Agent'] = 'HiveComboPlanner/1.0 (public wiki snapshot)'
def api(**args):
    for i in range(5):
        time.sleep(.45)
        try:
            r = session.get('https://bee-swarm-simulator.fandom.com/api.php',
                            params=dict(action='query', format='json', **args), timeout=45)
            r.raise_for_status()
            result = r.json()
            if 'error' in result:
                raise ValueError(result['error'])
            return result
        except (requests.RequestException, ValueError) as e:
            print(e, flush=True)
            time.sleep(max(2**(i+1),int(r.headers.get('Retry-After',0)) if 'r' in locals() else 0))
    raise RuntimeError(args)

NAMESPACES = [0,10,828,14,2900,4,12]

def collect(ns, resume=False):
    folder = root/'wiki'/str(ns)
    folder.mkdir(exist_ok=True, parents=True)
    pages = []
    token = {}
    while True:
        result = api(list='allpages', apnamespace=ns, aplimit=500, **token)
        pages.extend(result['query']['allpages'])
        if 'continue' not in result:
            break
        token = result['continue']
    write(folder/'index.json', pages)
    print(ns, len(pages),flush=True)
    ids = [p['pageid'] for p in pages]
    for offset in range(0,len(ids),50):
        batch = ids[offset:offset+50]
        dest = folder/('%06d.json'%offset)
        if resume and dest.exists() and json.loads(dest.read_text(encoding='utf8'))['ids']==batch:
            continue
        records = []
        while batch:
            result = api(pageids='|'.join(map(str,batch)), prop='revisions|info',
                         rvslots='main',rvprop='ids|timestamp|content|contentmodel')
            for p in result['query']['pages'].values():
                if 'revisions' in p and 'main' in p['revisions'][0]['slots'] and '*' in p['revisions'][0]['slots']['main']:
                    rev = p['revisions'][0]
                    records.append(dict(id=p['pageid'], title=p['title'], redirect='redirect' in p,
                        revision=rev['revid'], updated=rev['timestamp'], source=rev['slots']['main']['*']))
            remaining = sorted(set(batch)-{p['id'] for p in records})
            if len(remaining)==len(batch):
                raise RuntimeError(remaining)
            batch = remaining
        write(dest, dict(ids=ids[offset:offset+50], fetched=now(), pages=records))
        print(ns,offset,flush=True)
    for path in folder.glob('[0-9]*.json'):
        if int(path.stem)>=len(ids):
            path.unlink()

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser()
    parser.add_argument('--resume',action='store_true',help='Reuse completed batches with unchanged IDs')
    for namespace in NAMESPACES:
        collect(namespace, parser.parse_args().resume)
