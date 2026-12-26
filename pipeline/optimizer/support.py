"""Source counts are proxies for buff maintenance, not token uptime."""
import re
from collections import Counter
DRIVES=('red','blue','white','glitched')
STAGES={'starter':(20,6,2),'developing':(25,7,5),'established':(35,9,None)}
NATIVE={'Token Link':'Exhausted Music Rage Shocked','Haste':'Hasty Ninja Photon Shocked',
 'Melody':'Music','Baby Love':'Baby Tadpole','Honey Mark':'Festive Honey Carpenter',
 'Focus':'Commander Looker Music','Blue Boost':'Bucko Cool Diamond Frosty Tadpole'}
# Bees that know an ability some beequips ask for, from the Ability Tokens page.
ABILITY_TAGS={'Boost':'Rad Riley Shy Bucko Cool Diamond Frosty Tadpole Windy',
 'Blue Bomb':'Bumble Bubble Buoyant Frosty Ninja Vicious',
 'Bomb':'Rascal Demon Shy Fire Festive Bumble Bubble Buoyant Frosty Ninja Vicious '
        'Bomber Commander Exhausted Demo Lion Fuzzy'}
def drive_stats(drives):
    d={k:0 for k in DRIVES}
    d.update(drives or {})
    if set(d)!=set(DRIVES) or any(type(v)!=int or not 0<=v<=500 for v in d.values()):
        raise ValueError('Each applied drive count must be an integer from 0 to 500')
    g=d['glitched']
    full=sum(d.values())==2000
    return dict(counts=d,attack=round(d['red']*.03,2),convert=d['blue']*2,gather=d['white']*.25,
        ability_rate=round(g*.05,2),duplication=round((g//10)*.03+.5*full,2),
        mind_hack=round(.1*g,2),speed=10*full)

def drive_weights(t):
    # Real additive drive stats above. Weights here are assumptions.
    return dict(attack=.15*t['combat'],convert=.001*t['convert'],gather=.006*t['pollen'],
        ability_rate=.026*t['token'],duplication=.65*t['token'],mind_hack=.018*t['combat'],
        speed=.01,corruption=.8*t['pollen'])

def drive_points(d,p,t):
    # Corruption follows the hive's own color, or the average of the three.
    corruption=d['counts'].get(p, sum(d['counts'][k] for k in DRIVES[:3])/3)/500
    return sum(w*(corruption if k=='corruption' else d[k]) for k,w in drive_weights(t).items())

def wiki_rules(db,items):
    text=db.execute("select wikitext from wiki where title='Module:Beequip Stats/data'").fetchone()[0]
    rules={}
    for name in items:
        key='Toy Horn' if name=='Horn Ornament' else name
        m=re.search(r'(?m)^data(?:\.'+re.escape(key)+r'|\["'+re.escape(key)+r'"\])\s*=\s*\{(.*?)\n}',text,re.S|re.I)
        if not m:continue
        data=m[1]
        rarities=re.search(r'Rarities\s*=\s*\{([^}]+)',data)
        if rarities:items[name]['rarities']=re.findall(r'"(\w+)"',rarities[1])
        tag=re.search(r'AbilityTags\s*=\s*\{\s*"([^"]+)"',data)
        if tag:items[name]['types']=ABILITY_TAGS[tag[1]].split()
        base=data.split('Upgrades =')[0].partition('Abilities =')[2]
        rules[name]=[s for s in re.findall(r'Name = "([^"]+)"',base) if s in NATIVE]
    return rules

def grants(name,label,rules):
    return sorted(set(rules.get(name,()))|{s for s in NATIVE if s.lower() in label.lower()})

def support_targets(p,mode,size):
    if p=='attack':return {'Focus':3,'Melody':2,'Haste':2}
    if p=='early':return {'Focus':6,'Blue Boost':5,'Haste':4,'Melody':4,'Baby Love':4}
    if p in ('red','rbc-red'):return {'Token Link':6,'Haste':4,'Melody':3,'Honey Mark':3,'Baby Love':3}
    if p=='white':return {'Token Link':5,'Haste':4,'Melody':3,'Honey Mark':4,'Baby Love':4}
    if p in ('blue','rbc'):return {'Token Link':4,'Haste':3,'Melody':3,'Baby Love':4,'Blue Boost':4}
    return {'Token Link':4,'Haste':4,'Melody':3,'Baby Love':3}

def native(b,ability,gifted):
    return b in NATIVE[ability].split() and not (b=='Tadpole' and ability=='Baby Love' and not gifted)

def support_points(targets,p,mode):
    """Points for the 1st, 2nd, ... source of each support ability."""
    values={}
    for a,target in targets.items():
        reward=2.15 if p=='red' and mode=='boost' else 1.35
        if a=='Token Link' and mode=='ai':reward*=.82
        values[a]=[reward*(1-.3*j/target) for j in range(target)]
    return values

def coverage(m,count,gear,targets,gifted,p,mode):
    values=support_points(targets,p,mode)
    for a,points in values.items():
        source={i:-1 for b,i in count.items() if native(b,a,gifted)}
        source.update({i:-1 for i,g in gear.items() if a in g['grants']})
        for pt in points:source[m.var(pt)]=1
        m.bound(source,0)
    return values

def report(counts,gear,values,gifted):
    info={}
    for a,points in values.items():
        total=sum(n for b,n in counts.items() if native(b,a,gifted))
        bonus=sum(a in g['grants'] for g in gear)
        info[a]=dict(bee=total,gear=bonus,total=total+bonus,target=len(points),points=round(sum(points[:total+bonus]),5))
    return info
