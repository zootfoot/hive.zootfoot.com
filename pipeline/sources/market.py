import json,bs4,requests
from sources.wiki import now,root,write
URL='https://bssmvalues.com/values/beequips'
def refresh():
    response=requests.get(URL,timeout=45)
    response.raise_for_status()
    chunks=[]
    for el in bs4.BeautifulSoup(response.content,'html.parser').select('script'):
        if 'self.__next_f.push(' in el.text:
            obj=json.loads(el.text.split('push(',1)[1].rsplit(')',1)[0])
            if obj[0]==1:
                chunks.append(obj[1])
    payload=''.join(chunks)
    start=payload.index('{"Sticker":{"groups"')
    prices=json.JSONDecoder().raw_decode(payload[start:])[0]['Beequip']
    assert len(prices)>20 and 'Toy Drum' in prices
    write(root/'prices.json',dict(source=URL,fetched=now(),items=prices))
if __name__=='__main__':
    refresh()
