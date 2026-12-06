"""Exact source values for catch/processed charts; preserve all six source positions."""
from copy import deepcopy
import math
import re

CHART_IDS={'catch':'p1-fishing_catch_chart','processed':'p1-fishing_processed_chart'}


def fishing_data_key(key):return key.startswith('fishing_')


def fishing_text_key(key):return re.sub(r'^p\d+-','',key).startswith('fishing_')


def axis(maximum):
    raw=maximum*1.12/4
    power=10**math.floor(math.log10(raw))
    unit=next(factor*power for factor in (1,2,2.5,5,10) if factor*power>=raw)
    return {'valMin':0,'valMax':math.ceil(maximum*1.12/unit)*unit,'valUnit':unit,'valAuto':True}


def build_chart(record,kind):
    pairs=[item for item in record[f'fishing_{kind}_items'] if item['name'] and item['tonnes'] is not None and item['tonnes']>0]
    if not pairs:return None
    pairs=list(reversed(pairs));values=[item['tonnes']/1000 for item in pairs]
    point_formats={}
    for index,value in enumerate(values):
        digits=0 if value>=5 else 1
        while digits<6 and 0<value<.5*10**(-digits):digits+=1
        point_formats[str(index)]={'numFmt':'0'+('.'+'0'*digits if digits else '')}
    title='Вылов' if kind=='catch' else 'Переработанная продукция'
    return {'kind':'bar','barDir':'bar','grouping':'clustered','categories':[item['name'] for item in pairs],
            'series':[{'name':title,'values':values,'format':'0','labels':{'points':point_formats}}],
            **axis(max(values)),'labelNumFmt':'0','valNumFmt':'0.0' if max(values)<5 else '0',
            'sourceUnit':'tonnes','valueScale':.001,'valueUnit':'тыс. тонн','sourceYear':record.get('fishing_year'),
            'sourceIndices':[item['sourceIndex'] for item in pairs],'nativeTitle':f'{title}, тыс. тонн'}


def build_fishing(record):
    text={'p1-fishing_title':[['Рыболовство']], 'p1-fishing_catch_info':[['Вылов,'],['тыс. тонн']],
          'p1-fishing_processed_info':[['Переработанная продукция,'],['тыс. тонн']]}
    urls=record.get('fishing_source_urls') or []
    citation=[['Источник: ',{'t':'FAO FishStat','href':urls[0]}]] if urls else [['Источник: FAO FishStat']]
    text['p1-fishing_catch_chart_source']=citation
    text['p1-fishing_processed_chart_source']=citation
    return {CHART_IDS[kind]:build_chart(record,kind) for kind in CHART_IDS},text


def merge_fishing(current,record):
    result=deepcopy(current)
    result.setdefault('data',{}).update(record)
    charts,text=build_fishing(record)
    result.setdefault('text',{}).update(text)
    for key,value in charts.items():
        result.setdefault('charts',{}).pop(key,None)
        if value is not None:result['charts'][key]=value
    return result


def non_fishing(current):
    result=deepcopy(current)
    result['data']={key:value for key,value in result.get('data',{}).items() if not fishing_data_key(key)}
    result['text']={key:value for key,value in result.get('text',{}).items() if not fishing_text_key(key)}
    result['charts']={key:value for key,value in result.get('charts',{}).items() if key not in CHART_IDS.values()}
    return result
