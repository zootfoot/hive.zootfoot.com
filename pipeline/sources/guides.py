from sources.wiki import root, write, now
import requests, bs4, time, hashlib, concurrent.futures, re
from urllib.parse import urlparse
from pathlib import Path

folder = root/'guides'
assets = root/'guide-images'
folder.mkdir(exist_ok=True)
assets.mkdir(exist_ok=True)

def get(url):
    for attempt in range(3):
        r=requests.get(url,timeout=40)
        if r.status_code not in (429,500,502,503,504):
            break
        time.sleep(int(r.headers.get('Retry-After',5*(attempt+1))))
    r.raise_for_status()
    return r

def image(url):
    try:
        if urlparse(url).hostname not in ('docs.google.com','lh3.googleusercontent.com'):
            return None
        r=get(url)
        ext=r.headers['Content-Type'].split(';')[0].split('/')[-1]
        if ext not in ('png','jpeg','gif','webp'):
            return None
        name=hashlib.sha256(r.content).hexdigest()+'.'+ext
        (assets/name).write_bytes(r.content)
        return name
    except Exception:
        return None

def download(line):
    key,doc=line.split()
    url='https://docs.google.com/document/d/'+doc+'/mobilebasic'
    soup=bs4.BeautifulSoup(get(url).content,'html.parser',from_encoding='utf-8')
    body=soup.select_one('.doc')
    assert body and len(body.get_text(strip=True))>100
    imgs=body.select('img')
    for n,img in enumerate(imgs):
        img.insert_after(' [image %d] '%n)
    for br in body.select('br'):
        br.replace_with('\n')
    for tag in body.select('p,li,h1,h2,h3,h4,h5,h6,tr'):
        tag.insert_after('\n')
    lines=[s.strip() for s in body.get_text().splitlines() if s.strip()]
    obj=dict(title=soup.title.get_text(),url=url,fetched=now(),lines=lines,
             links=[dict(label=a.get_text(),url=a['href']) for a in body.select('a[href]')],
             images=[dict(alt=i.get('alt'),file=None) for i in imgs])
    print(key,len(lines),len(imgs),flush=True)
    path=folder/(key+'.json')
    return path,obj,[i.get('src','') for i in imgs]

if __name__=='__main__':
    jobs=[]
    failures=[]
    for line in (Path(__file__).parent / 'guides.txt').read_text().splitlines():
        try:
            jobs.append(download(line))
        except Exception as e:
            failures.append(line)
            print(line,repr(e),flush=True)
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        for path,obj,urls in jobs:
            for item,name in zip(obj['images'],pool.map(image,urls)):
                item['file']=name
            if all(x['file'] for x in obj['images']):
                write(path,obj)
            else:
                failures.append(path.stem)
            print(path,sum(bool(x['file']) for x in obj['images']),flush=True)
    if failures:
        raise RuntimeError(failures)
