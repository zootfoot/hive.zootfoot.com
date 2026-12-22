import sqlite3,json
from pathlib import Path
from sources.wiki import root

def render():
    db=sqlite3.connect(str(root/'hive.sqlite'))
    def query(sql):
        return db.execute(sql).fetchall()
    rows=[]
    for cid,name,level,mutation,effect in query('select id,name,level,mutation,effect from combos order by priority'):
        slots=db.execute('select c,r,bee,gifted_required from combo_slots where combo_id=? order by idx',(cid,)).fetchall()
        label='  /  '.join(('*' if g else '')+bee for c,r,bee,g in slots)
        rows.append(['Combos',name,f'{cid}   ·   Level {level}   ·   '+(mutation or 'No mutation required'),
                     label+'\n'+effect,None,slots])
    for bee,color,rarity,energy,speed,attack,p,t,h,s,bonus,url in query('select bee,color,rarity,energy,speed,attack,pollen,gather_seconds,honey,convert_seconds,gifted_bonus,url from bees join wiki using(page_id) order by bee'):
        rows.append(['Bees',bee+' Bee',color+'   ·   '+rarity,f'Gifted  {bonus}\nAttack {attack}    Speed {speed}    Energy {energy}\n{p:g} pollen / {t:g}s    {h:g} honey / {s:g}s',url])
    for title,date,body,url in query('select title,updated,wikitext,url from wiki where namespace=0 and redirect=0 order by title'):
        rows.append(['Wiki',title,date[:10],body,url])
    for key,title,url in query('select guide,title,url from guides order by title'):
        images=dict(db.execute('select idx,file from guide_images where guide=?',(key,)))
        for n,line in db.execute('select line,body from guide_lines where guide=? order by line',(key,)):
            rows.append(['Guides',title,'Line '+str(n),line,url,None,images if '[image ' in line else None])
    # Store each guide's image map just once.
    maps={}
    for row in rows:
        if len(row)>6 and row[6]:
            maps[row[4]]=row[6]
        del row[6:]
    db.close()
    blob=json.dumps([rows,maps],ensure_ascii=False).replace('<',r'\u003c')
    (root/'browse.html').write_text((Path(__file__).parent / 'browser.html').read_text(encoding='utf8').replace('DATA_HERE',blob),encoding='utf8')

if __name__=='__main__':
    render()
