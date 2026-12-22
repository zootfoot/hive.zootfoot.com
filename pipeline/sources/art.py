"""Save the face and equipment artwork listed in the combo data snapshot, and art.json, which maps names to files."""
import json,re,requests,concurrent.futures
from pathlib import Path
PUBLIC=Path(__file__).resolve().parents[2] / 'public'
def get(pair):
    k,v=pair
    for _ in range(3):
        r=requests.get(v['url'],timeout=20)
        if r.ok and r.content.startswith(b'\x89PNG'):
            file='img/art/'+re.sub('[^a-z0-9]+','-',k.lower()).strip('-')+'.png'
            (PUBLIC / file).write_bytes(r.content)
            return k,file
    raise ValueError(k)
if __name__=='__main__':
    d=json.loads((Path(__file__).resolve().parents[1] / 'data' / 'combos.json').read_text(encoding='utf8'))
    (PUBLIC / 'img' / 'art').mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        result=dict(pool.map(get,{**d['bees'],**d['beequips']}.items()))
    (PUBLIC / 'data' / 'art.json').write_text(json.dumps(result))
    print(len(result))
