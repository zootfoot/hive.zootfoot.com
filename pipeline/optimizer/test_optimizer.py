"""Run after sweep.py: checks every precomputed build and a few custom runs."""
from optimizer.optimize import *

def test():
    rows=load('builds/candidates.json')
    index={}
    for r in rows:
        validate(r)
        key=(r['profile'],r['mode'],r['slots'],r['budget'])
        assert key not in index
        index[key]=r
        for j,v in r['control']['changes'].items():
            assert r['counts'].get(j,0)-r['control']['counts'].get(j,0)==v
        assert sum(r['control']['changes'].values())==0
        for other in rows:
            if (r['profile']==other['profile'] and r['mode']==other['mode'] and
                other['slots']<=r['slots'] and other['budget']<=r['budget']):
                assert other['points']<=r['points'],key
    assert len(index)==210
    for args in [dict(profile='early',size=25,slots=0),dict(profile='open',slots=15,budget='3.75'),
                 dict(profile='blue',mode='ai',pickup=.6,exclude=['Bear','Digital'],budget=0),
                 dict(profile='red',level=15,combo_weight=0)]:
        validate(optimize(**args))
    print('Passed 210 builds, both budget axes and four custom runs')
    for stage,(size,level,limit) in support.STAGES.items():
        r=optimize('early',stage=stage)
        assert r['size']==size and r['level']==level and not r['digital_available']
        if limit:assert sum(n for b,n in r['counts'].items() if bees[b]['rarity']=='Legendary')<=limit
    r=index['red','boost',13,1000]
    assert all(v['total']>=v['target'] for v in r['coverage'].values())
    assert all(k in rules for k in ['Paper Angel','Kazoo','Toy Drum'])
    assert 'Digital' not in optimize(digital=False)['counts']
    full=optimize(budget=7543.21,drives=dict.fromkeys(support.DRIVES,500))
    validate(full)
    assert full['drives']['duplication']==2 and full['drives']['speed']==10
    for n in [-1,501,1.5]:
        try:support.drive_stats({'blue':n})
        except ValueError:continue
        raise AssertionError(n)
if __name__=='__main__':test()
