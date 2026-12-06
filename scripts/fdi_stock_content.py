"""FDI stock text in source units; only FDI raw fields and the requested caption change."""
from copy import deepcopy
from decimal import Decimal,ROUND_HALF_UP

FDI_DATA_KEYS=frozenset({'fdi_stock','fdi_stock_year','fdi_stock_unit','fdi_stock_source','fdi_stock_source_url','fdi_stock_source_sheet',
                         'fdi_stock_source_book','fdi_stock_source_cell','fdi_stock_year_header','fdi_stock_number_format'})
FDI_TEXT_KEYS=frozenset({'p1-fdi_stock','p1-fdi_stock_year','p1-fdi_year','p1-investors_source'})


def build_fdi_stock(record):
    value=record.get('fdi_stock');year=record.get('fdi_stock_year')
    # Keep raw percentage points and round only the displayed value to an integer.
    amount=''
    if value is not None:
        number=Decimal(str(value)).quantize(Decimal('1'),rounding=ROUND_HALF_UP)
        amount=('0' if number==0 else format(number,'f')).replace('.',',')+'% ВВП'
    caption=f'Накопленные ПИИ, {int(year)} г.' if year is not None else ''
    return {'p1-fdi_stock':[[amount]],'p1-fdi_stock_year':[[caption]],'p1-fdi_year':[[caption]]}


def merge_fdi_stock(current,record):
    from source_annotations import annotation_text
    result=deepcopy(current);result.setdefault('data',{}).update(record);result.setdefault('text',{}).update(build_fdi_stock(record))
    result['text']['p1-investors_source']=annotation_text(current.get('data',{}))['p1-investors_source']
    return result


def non_fdi(current):
    result=deepcopy(current);result['data']={k:v for k,v in result.get('data',{}).items() if k not in FDI_DATA_KEYS}
    result['text']={k:v for k,v in result.get('text',{}).items() if k not in FDI_TEXT_KEYS};return result
