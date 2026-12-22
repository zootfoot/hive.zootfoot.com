"""Precompute the meta builds for every goal, playstyle, budget and beequip count, and write them for the website."""
from optimizer.optimize import *
from sources.wiki import write
import csv,sys
OUT=ROOT/'builds'
def export(rows):
    OUT.mkdir(exist_ok=True)
    write(OUT/'candidates.json',rows)
    with (OUT/'summary.csv').open('w',encoding='utf8',newline='') as file:
        w=csv.writer(file)
        w.writerow(['profile','mode','budget','slots','used','spend','points','combo_count','swaps_vs_control','combo_ids',*bees])
        for r in rows:
            w.writerow([r[k] for k in ('profile','mode','budget','slots')]+[len(r['gear']),r['spend'],r['points'],
               len(r['active']),sum(max(0,n) for n in r['control']['changes'].values()),
               ' '.join(c['id'] for c in r['active']),*[r['counts'].get(b,0) for b in bees]])
    write_site('builds.json',rows)
    write_site('scores.json',build_solver_data())

def goals():
    return [(p,m) for p in PROFILES for m in (MODES if p in ('red','blue','white','mixed','open','early') else ['boost'])]

def build_solver_data():
    """Everything the website needs to score a hive like this package does, keyed by 'profile/mode'."""
    combo_scores,bee_scores,support_scores,drive_scores,flower_scores={},{},{},{},{}
    for p,m in goals():
        goal=p+'/'+m
        q=MODES[m]
        t=traits(p,m,q)
        amulets,alts,_=scenario.settings([],{},{})
        # The builds are scored after this step, so the website's scores must be too.
        scenario.condition(t,amulets,alts,profile=p,mode=m,level=9 if p=='early' else 20)
        w=effects(t,profile=p)
        combo_scores[goal]={k:round(v,3) for k,v in w.items() if v>0}
        prior,_=evidence(db,p,m)
        bee_scores[goal]={}
        for b,row in bees.items():
            unit=marginal(row,p,m,t,q,prior,p!='early')
            # Points of the 1st, 2nd, ... copy. Further copies repeat the last value.
            curve=[round(unit(i),3) for i in range(1,2 if row['rarity']=='Event' else 51)]
            while len(curve)>1 and curve[-1]==curve[-2]:curve.pop()
            bee_scores[goal][b]=curve
        support_scores[goal]={a:[round(v,4) for v in pts] for a,pts in
            support.support_points(support.support_targets(p,m,50),p,m).items()}
        drive_scores[goal]={k:round(v,6) for k,v in support.drive_weights(t).items()}
        flower_scores[goal]=scenario.INSPIRE_POINTS*t['pollen']
    return dict(comboScores=combo_scores,beeScores=bee_scores,supportScores=support_scores,driveScores=drive_scores,flowerScores=flower_scores,
        native={k:v.split() for k,v in support.NATIVE.items()},altRules=scenario.ALT_RULES)

def write_site(name,obj):
    """Write a file the website reads."""
    SITE.mkdir(exist_ok=True)
    (SITE/name).write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':')),encoding='utf8')

if __name__=='__main__':
    if sys.argv[1:]==['scores']:  # the weights changed but the builds didn't
        write_site('scores.json',build_solver_data())
        sys.exit()
    rows=[]
    for p,m in goals():
        print(p,m,flush=True)
        best={}
        for cap in [0,25,100,250,1000]:
            for slots in [13,15]:
                def winner(weight):
                    new=optimize(p,m,slots,cap,combo_weight=weight)
                    pool=[new]+[old for (w,s),old in best.items() if w==weight and s<=slots]
                    choice=max(pool,key=lambda v:(v['points'],-v['spend']))
                    r=dict(choice,budget=cap,slots=slots)
                    if choice is not new:
                        r['retained_from']=choice.get('retained_from',[choice['budget'],choice['slots']])
                    validate(r)
                    best[weight,slots]=r
                    return r
                r=winner(1)
                c=winner(0)
                r['control']=compare(r,c)
                rows.append(r)
    export(rows)
