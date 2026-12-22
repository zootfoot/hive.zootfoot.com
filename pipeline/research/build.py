"""Build offline research tables and verify source coverage."""
import json, re, csv, sqlite3, hashlib
from pathlib import Path
from sources.wiki import root, write, now, NAMESPACES

def read(path):
    return json.loads(path.read_text(encoding='utf8'))

def clean(text):
    return re.sub(r'\[\[(?:[^\]\n]*\|)?([^\]\n]+)\]\]',r'\1',text).replace("'''","").strip()

def bee_stats(p):
    v=p['source']
    fields={k.lower():s.strip() for k,s in re.findall(r'\|\s*(\w+)\s*=\s*([^|\n}]+)',v[:550])}
    plain=clean(v)
    def amount(verb):
        return re.search(verb+r' (\d+) (?:pollen|honey) in ([\d.]+) seconds?',plain,re.I).groups()
    gift=re.search(r'Gifted Hive Bonus\s*:\s*([^\n]+)',plain,re.I)[1]
    abilities=re.split(r'=+\s*Abilities\s*=+',v,flags=re.I)[1]
    abilities=re.split(r'\n\s*==',abilities)[0].strip()
    return (p['title'][:-4],p['id'],fields['color'],fields['rarity'],fields['energy'],
            fields['speed'],fields['attack'],*amount('Collects'),*amount('Makes'),gift,abilities)

def placements(slots):
    # Translate the shape in doubled vertical coordinates. No rotations or mirrors.
    def y(c,r):
        return 2*r+(c%2==0)
    first=slots[0]
    for a in range(1,6):
        for b in range(1,11):
            cells=[]
            for s in slots:
                c=s['c']+a-first['c']
                u=y(s['c'],s['r'])+y(a,b)-y(first['c'],first['r'])-y(c,0)
                if u%2 or not (1<=c<=5 and 2<=u<=20):
                    break
                cells.append((c,u//2))
            else:
                assert len(set(cells))==len(slots)
                yield a,b,cells

def build():
    out=root/'tables'
    out.mkdir(exist_ok=True)
    temp=root/'build.tmp'
    temp.unlink(missing_ok=True)
    db=sqlite3.connect(str(temp))
    db.executescript("""
    PRAGMA foreign_keys=ON;
    CREATE TABLE wiki(page_id INTEGER PRIMARY KEY,namespace INTEGER,title TEXT,redirect INTEGER,
      revision INTEGER,updated TEXT,fetched TEXT,url TEXT,wikitext TEXT);
    CREATE TABLE bees(bee TEXT PRIMARY KEY,page_id INTEGER REFERENCES wiki,color TEXT,rarity TEXT,
      energy NUMERIC,speed REAL,attack REAL,pollen REAL,gather_seconds REAL,honey REAL,
      convert_seconds REAL,gifted_bonus TEXT,abilities_wikitext TEXT);
    CREATE TABLE combos(id TEXT PRIMARY KEY,priority INTEGER,name TEXT,level INTEGER,
      mutation TEXT,color_hex TEXT,effect TEXT);
    CREATE TABLE combo_slots(combo_id TEXT REFERENCES combos,idx INTEGER,c INTEGER,r INTEGER,
      bee TEXT REFERENCES bees,gifted_required INTEGER,PRIMARY KEY(combo_id,idx));
    CREATE TABLE placements(combo_id TEXT REFERENCES combos,anchor_c INTEGER,anchor_r INTEGER,
      mask INTEGER, cells_json TEXT,PRIMARY KEY(combo_id,mask));
    CREATE TABLE beequips(name TEXT PRIMARY KEY,rarity TEXT,level INTEGER,equip_limit INTEGER,
      gifted_required INTEGER,color TEXT,types_json TEXT,mutation_json TEXT,mutation_group TEXT);
    CREATE TABLE beequip_stats(name TEXT REFERENCES beequips,kind TEXT,stat TEXT,
      percent INTEGER,minimum REAL,maximum REAL,display_value REAL,fixed INTEGER);
    CREATE TABLE guides(guide TEXT PRIMARY KEY,title TEXT,url TEXT,fetched TEXT);
    CREATE TABLE guide_lines(guide TEXT REFERENCES guides,line INTEGER,body TEXT,PRIMARY KEY(guide,line));
    CREATE TABLE guide_images(guide TEXT REFERENCES guides,idx INTEGER,file TEXT,alt TEXT,PRIMARY KEY(guide,idx));
    CREATE TABLE disagreements(bee TEXT,field TEXT,wiki TEXT,fan TEXT);
    CREATE VIRTUAL TABLE search USING fts5(source,ref,body);
    """)
    def add(table,*values):
        db.execute('INSERT INTO '+table+' VALUES ('+','.join('?'*len(values))+')',values)
    counts={}
    for ns in NAMESPACES:
        folder=root/'wiki'/str(ns)
        expected={x['pageid']:x['title'] for x in read(folder/'index.json')}
        seen={}
        for f in sorted(folder.glob('[0-9]*.json')):
            chunk=read(f)
            for p in chunk['pages']:
                seen[p['id']]=p['title']
                link='https://bee-swarm-simulator.fandom.com/wiki/Special:PermanentLink/'+str(p['revision'])
                add('wiki',p['id'],ns,p['title'],p['redirect'],p['revision'],p['updated'],chunk['fetched'],link,p['source'])
                if ns==0 and not p['redirect'] and re.search(r'{{Bee\s*\|',p['source'],re.I):
                    add('bees',*bee_stats(p))
        assert seen==expected,ns
        counts['namespace_'+str(ns)]=len(seen)
    fan=read(root/'combos.json')
    db.execute('CREATE TABLE fan_source(fetched TEXT,html_sha256 TEXT)')
    add('fan_source',fan['fetched'],fan['html_sha256'])
    assert set(fan['bees'])=={r[0] for r in db.execute('SELECT bee FROM bees')}
    for bee,color,rarity in db.execute('SELECT bee,color,rarity FROM bees'):
        info=fan['bees'][bee]
        fc={'243,73,45':'Red','59,142,209':'Blue'}.get(info['fc'],'Colorless')
        for field,w,m in [('color',color,fc),('rarity',rarity,info['rarity'])]:
            if w!=m:
                add('disagreements',bee,field,w,m)
    for i,x in enumerate(fan['combos']):
        cid=x['id']
        add('combos',cid,i,x['name'],x['level'],x['mutation'],x['color'],x['effect'])
        for idx,s in enumerate(x['slots']):
            add('combo_slots',cid,idx,s['c'],s['r'],s['bee'],s['gifted'])
        shapes=list(placements(x['slots']))
        assert shapes,cid
        for c,r,cells in shapes:
            mask=sum(1<<((b-1)*5+a-1) for a,b in cells)
            add('placements',cid,c,r,mask,json.dumps(cells))
    for name,b in fan['beequips'].items():
        add('beequips',name,b['rarity'],b.get('lvl'),b.get('limit'),b.get('gifted'),b.get('color'),
            json.dumps(b.get('types')),json.dumps(b.get('mut')),b.get('mutGroup'))
        for s in b['stats']:
            add('beequip_stats',name,*(s.get(k) for k in ['kind','stat','pct','min','max','val','fixed']))
    verified=set()
    for line in (root.parent / 'sources' / 'guides.txt').read_text().splitlines():
        key,doc=line.split()
        g=read(root/'guides'/(key+'.json'))
        assert doc in g['url'] and g['lines']
        add('guides',key,g['title'],g['url'],g['fetched'])
        for n,body in enumerate(g['lines'],1):
            add('guide_lines',key,n,body)
        for n,img in enumerate(g['images']):
            name=img['file']
            if name not in verified:
                img_path=root/'guide-images'/name  # guide images are not in the repo; checked when downloaded
                assert name and (not img_path.is_file() or hashlib.sha256(img_path.read_bytes()).hexdigest()==name.split('.')[0]),(key,n)
                verified.add(name)
            add('guide_images',key,n,name,img['alt'])
    counts['unique_images']=len(verified)
    db.executescript("""
    INSERT INTO search SELECT 'wiki',title,wikitext FROM wiki;
    INSERT INTO search SELECT 'guide',guide||'#'||line,body FROM guide_lines;
    INSERT INTO search SELECT 'fan',id,name||' '||effect FROM combos;
    """)
    for table in ['wiki','bees','combos','combo_slots','placements','beequips','beequip_stats',
                  'guides','guide_lines','guide_images','disagreements','fan_source']:
        counts[table]=db.execute('SELECT COUNT(*) FROM '+table).fetchone()[0]
        cur=db.execute('SELECT '+('page_id,namespace,title,redirect,revision,updated,fetched,url' if table=='wiki' else '*')+' FROM '+table)
        with (out/(table+'.csv')).open('w',encoding='utf8',newline='') as f:
            writer=csv.writer(f)
            writer.writerow([x[0] for x in cur.description])
            writer.writerows(cur)
    counts['main_redirects']=db.execute('SELECT sum(redirect) FROM wiki WHERE namespace=0').fetchone()[0]
    assert db.execute('PRAGMA integrity_check').fetchone()==('ok',)
    db.commit()
    db.close()
    temp.replace(root/'hive.sqlite')
    write(root/'coverage.json',dict(built=now(),counts=counts))
    from research.browser import render
    render()
    print(counts)

if __name__=='__main__':
    build()
