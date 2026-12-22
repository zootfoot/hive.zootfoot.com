"""Cache public face and equipment artwork listed in the combo data snapshot."""
import json,requests,base64,concurrent.futures
from pathlib import Path
def get(pair):
    k,v=pair
    for _ in range(3):
        r=requests.get(v['url'],timeout=20)
        if r.ok and r.content.startswith(b'\x89PNG'):
            return k,'data:image/png;base64,'+base64.b64encode(r.content).decode()
    raise ValueError(k)
if __name__=='__main__':
    d=json.loads((Path(__file__).resolve().parents[1] / 'data' / 'combos.json').read_text(encoding='utf8'))
    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        result=dict(pool.map(get,{**d['bees'],**d['beequips']}.items()))
    (Path(__file__).resolve().parents[1].parent / 'public' / 'data' / 'art.json').write_text(json.dumps(result))
    print(len(result))
