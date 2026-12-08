"""Read all six catch and processed positions from the direct fish sheet, without Excel edits."""
import hashlib
import math
from pathlib import Path
import openpyxl
from openpyxl.utils.cell import get_column_letter
from education_source import COUNTRY_ALIASES as LEGACY_COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_CODES, ISO3
from tourism_source import _hyperlinks

COUNTRY_ALIASES = {**ISO3, **LEGACY_COUNTRY_ALIASES}


def text(cell):
    return cell.value.strip().replace('\u2014','\u2013') if cell.data_type not in ('e','f') and isinstance(cell.value,str) and cell.value.strip() else None


def number(cell):
    value=cell.value
    return value if cell.data_type not in ('e','f') and isinstance(value,(int,float)) and not isinstance(value,bool) and math.isfinite(value) and value>=0 else None


def read_fishing(path, required_codes=COUNTRY_CODES):
    path=Path(path);before=hashlib.sha256(path.read_bytes()).hexdigest()
    workbook=openpyxl.load_workbook(path,read_only=True,data_only=True)
    try:
        sheet=workbook['fish'];rows=list(sheet.iter_rows())
        required={'value_1_catch','name_1_catch','value_1_processed','name_1_processed'}
        for header_index, header in enumerate(rows[:20]):
            columns={str(cell.value).strip():index for index,cell in enumerate(header) if cell.value is not None}
            if required<=columns.keys():
                break
        else:
            raise ValueError('Missing direct fish headers; current country JSON preserved')
        records={code:{'fishing_catch_items':None,'fishing_processed_items':None} for code in required_codes}
        audit=[];errors=[];links=_hyperlinks(path,'fish')
        for kind,country_column in [('catch',0),('processed',14)]:
            for row_number,row in enumerate(rows[header_index + 1:], header_index + 2):
                code=COUNTRY_ALIASES.get(normalized(row[country_column].value))
                if not code:continue
                key=f'fishing_{kind}_items'
                if code not in records:
                    if required_codes: continue
                    records[code]={'fishing_catch_items':None,'fishing_processed_items':None}
                if records[code][key] is not None:raise ValueError(f'Duplicate fish {kind} source row for {code}')
                items=[]
                for index in range(1,7):
                    if kind=='catch':
                        name_key=f'name_{index}_catch' if index<6 else 'name_others'
                        value_key=f'value_{index}_catch' if index<6 else 'value_others'
                    else:
                        name_key=('name_4' if index==4 and 'name_4_processed' not in columns else f'name_{index}_processed') if index<6 else 'name_others_processed'
                        value_key=f'value_{index}_processed' if index<6 else 'value_others_processed'
                    if name_key not in columns or value_key not in columns:raise ValueError(f'Missing fish columns: {name_key}/{value_key}')
                    name_cell=row[columns[name_key]];value_cell=row[columns[value_key]]
                    name=text(name_cell);value=number(value_cell)
                    source_cells={'name':f'fish!{get_column_letter(columns[name_key]+1)}{row_number}',
                                  'value':f'fish!{get_column_letter(columns[value_key]+1)}{row_number}'}
                    if value_cell.value is not None and value is None:errors.append({'code':code,'kind':kind,'sourceIndex':index,'cell':source_cells['value'],'raw':str(value_cell.value)})
                    items.append({'sourceIndex':index,'name':name,'tonnes':value,'cells':source_cells})
                records[code][key]=items
                audit.append({'code':code,'kind':kind,'row':row_number,'items':items})
        for code,record in records.items():
            for field,items in record.items():
                if items is not None: continue
                if required_codes: raise ValueError(f'Missing fish country row: {code}')
                record[field]=[]
            record.update({'fishing_source_sheet':'fish','fishing_source_book':path.name,'fishing_source_unit':'tonnes',
                           'fishing_display_unit':'тыс. тонн','fishing_value_scale':.001,'fishing_year':None,
                           'fishing_source':'FAO FishStat','fishing_source_authority':'authored user template',
                           'fishing_source_urls':[]})
            for kind in ('catch','processed'):
                record[f'fishing_{kind}_available']=any(item['name'] and item['tonnes'] is not None and item['tonnes']>0 for item in record[f'fishing_{kind}_items'])
        source_urls=list(dict.fromkeys(value for value in links.values() if str(value).startswith(('https://','http://'))))
        for record in records.values():record['fishing_source_urls']=source_urls
    finally:workbook.close()
    assert hashlib.sha256(path.read_bytes()).hexdigest()==before,'Excel changed during readonly fishing read'
    return records,{'source':str(path),'sha256':before,'workbookUnchanged':True,'rows':audit,'errors':errors,
                    'yearPolicy':'No year in Excel. Raw fishing_year is null; authored template 2024 caption remains a renderer fallback.',
                    'units':'Raw tonnes divided by 1000 exactly once for thousand-tonne chart caches.'}
