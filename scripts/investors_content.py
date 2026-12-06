"""Exact investor percentage caches, localized labels, and total text without renormalization."""
from copy import deepcopy
from decimal import Decimal,ROUND_HALF_UP
from investors_source import RAW_FIELDS,META_FIELDS
from source_annotations import RUSSIA_NOTE

DATA_KEYS=frozenset(RAW_FIELDS+META_FIELDS)
TEXT_KEYS=frozenset({'p1-investors_title','p1-investors_info','p1-investors_caption','p1-investors_total','p1-investors_russia_note',
                     *[f'p1-inv_{i}' for i in range(1,6)],*[f'p1-sh_inv_{i}' for i in range(1,6)],'p1-inv_others','p1-sh_others'})
CHART_ID='p1-investors_chart'


def display(value,digits=2):
    amount=Decimal(str(value)).quantize(Decimal(1).scaleb(-digits),rounding=ROUND_HALF_UP)
    return ('0' if amount==0 else format(amount,'f').rstrip('0').rstrip('.') if digits else format(amount,'f')).replace('.',',')


def name_ru(raw):
    from import_gdp import INVESTOR_NAMES
    extra = {'Japan': 'Япония', 'Malaysia': 'Малайзия', 'Taiwan Province of China': 'Тайвань, Китай',
             'Kazakhstan, Republic of': 'Казахстан', 'Russian Federation': 'Россия',
             'Cyprus': 'Кипр', 'Hungary': 'Венгрия', 'Austria': 'Австрия',
             'Jersey': 'Джерси', 'Uruguay': 'Уругвай'}
    return INVESTOR_NAMES.get(raw) or extra.get(raw) or raw


def build_investors(record):
    names=[name_ru(record[f'inv_{i}']) for i in range(1,6)]+['Другие страны']
    shares=[record[f'sh_inv_{i}'] for i in range(1,6)]+[record['sh_others']]
    active=[index for index,(name,share) in enumerate(zip(names,shares)) if name and share is not None and share>0]
    year=record.get('investors_year');year_text=f' в {int(year)} г.' if year is not None else ''
    chart={'kind':'doughnut','categories':[names[i] for i in active],
           'series':[{'name':'Доля накопленных ПИИ','values':[shares[i]/100 for i in active],'format':'0%'}],
           'sourceIndices':[i+1 for i in active],'sourceYear':year,'sourceUnit':'percent','valueScale':.01,
           'sourceAmountsMln':[record['investors_amounts_mln'][i] for i in active],
           'totalInwardMillionUSD':record.get('investors_total_mln'),'nativeTitle':f'Основные инвесторы{year_text}, доля в %'}
    text={'p1-investors_title':[['Ключевые инвесторы']], 'p1-investors_info':[[f'Основные инвесторы{year_text}, доля в %']],
          'p1-investors_caption':[['Доли партнеров, %']], 'p1-inv_others':[['Другие страны']], 'p1-sh_others':[[display(record['sh_others'],3)+'%']]}
    for i in range(1,6):text[f'p1-inv_{i}']=[[names[i-1]]];text[f'p1-sh_inv_{i}']=[[display(shares[i-1],3)+'%']]
    total=record.get('investors_total_mln')
    text['p1-investors_total']=[[display(total/1000,3 if 0<abs(total/1000)<1 else 2)],['млрд долл. США']] if total is not None else [['']]
    russia=record.get('investors_russia_share_pct')
    if russia is not None:text['p1-investors_russia_note']=[[f'в т.ч. Россия {display(russia,3)}% {RUSSIA_NOTE}']]
    return chart,text


def merge_investors(current,record):
    result=deepcopy(current);result.setdefault('data',{}).update(record);chart,text=build_investors(record)
    result.setdefault('charts',{})[CHART_ID]=chart;result.setdefault('text',{}).update(text);return result


def non_investors(current):
    result=deepcopy(current);result['data']={k:v for k,v in result.get('data',{}).items() if k not in DATA_KEYS}
    result['text']={k:v for k,v in result.get('text',{}).items() if k not in TEXT_KEYS};result['charts']={k:v for k,v in result.get('charts',{}).items() if k!=CHART_ID};return result
