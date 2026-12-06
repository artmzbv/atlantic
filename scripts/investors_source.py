"""Read named IMF DIP investor shares directly; preserve percentage points and million USD."""
from decimal import Decimal
import hashlib
import math
from pathlib import Path
import openpyxl
from openpyxl.utils.cell import get_column_letter
from education_source import COUNTRY_ALIASES as LEGACY_COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_CODES, ISO3


COUNTRY_ALIASES = {**ISO3, **LEGACY_COUNTRY_ALIASES}

RAW_FIELDS=tuple(f'inv_{i}' for i in range(1,6))+tuple(f'sh_inv_{i}' for i in range(1,6))+('sh_others',)
META_FIELDS=('investors_year','investors_total_mln','investors_total_basis','investors_reported','investors_amounts_mln',
             'investors_russia_share_pct','investors_source_sheet','investors_source_book','investors_share_unit','investors_others_source')


def number(cell):
    raw=cell.value
    return raw if cell.data_type not in ('e','f') and isinstance(raw,(int,float)) and not isinstance(raw,bool) and math.isfinite(raw) else None


def text(cell):
    return cell.value.strip() if cell.data_type not in ('e','f') and isinstance(cell.value,str) and cell.value.strip() else None


def read_investors(path):
    path=Path(path);before=hashlib.sha256(path.read_bytes()).hexdigest();w=openpyxl.load_workbook(path,read_only=True,data_only=True)
    try:
        rows = list(w['fdi'].iter_rows())
        required = {'recipient_name', 'year', 'total_inward_usd_mn',
                    *[f'investor_{i}' for i in range(1, 6)], *[f'investor_{i}_share_pct' for i in range(1, 6)]}
        for header_row, row in enumerate(rows[:30], 1):
            cols = {str(cell.value).strip(): index for index, cell in enumerate(row) if cell.value is not None}
            if required <= cols.keys():
                break
        else:
            raise ValueError('Missing named FDI breakdown headers; existing countries preserved')
        lookup={}
        if 'Sheet1' in w.sheetnames:
            rr=list(w['Sheet1'].iter_rows(max_row=len(COUNTRY_CODES)+1));headers={str(c.value).strip():i for i,c in enumerate(rr[0]) if c.value is not None}
            for row in rr[1:]:
                code=next((COUNTRY_ALIASES.get(normalized(c.value)) for c in row[:4] if COUNTRY_ALIASES.get(normalized(c.value))),None)
                if code:lookup[code]=(row,headers)
        records={};audit=[]
        for row_number,row in enumerate(rows[header_row:],header_row + 1):
            code=COUNTRY_ALIASES.get(normalized(row[cols['recipient_name']].value))
            if not code:continue
            if code in records:raise ValueError(f'Duplicate FDI country row: {code}')
            record={};cells={}
            for i in range(1,6):
                name_cell=row[cols[f'investor_{i}']];share_cell=row[cols[f'investor_{i}_share_pct']]
                name=text(name_cell);share=number(share_cell)
                if name is None or share is None or not 0<=share<=100:raise ValueError(f'Incomplete investor source pair: {code}/{i}')
                if '%' in (share_cell.number_format or ''):raise ValueError(f'Ambiguous fractional format under share_pct header: {code}/{i}')
                record[f'inv_{i}']=name;record[f'sh_inv_{i}']=share
                cells[f'inv_{i}']=f'fdi!{get_column_letter(cols[f"investor_{i}"]+1)}{row_number}'
                cells[f'sh_inv_{i}']=f'fdi!{get_column_letter(cols[f"investor_{i}_share_pct"]+1)}{row_number}'
            residual=float(Decimal('100')-sum(Decimal(str(record[f'sh_inv_{i}'])) for i in range(1,6)))
            if residual<0:raise ValueError(f'Top five investor percentages exceed100: {code}')
            others=residual;others_source='100 minus the five named source percentages'
            if code in lookup:
                cached,headers=lookup[code]
                matched=all(key in headers for key in RAW_FIELDS) and all(text(cached[headers[f'inv_{i}']])==record[f'inv_{i}'] and number(cached[headers[f'sh_inv_{i}']])==record[f'sh_inv_{i}'] for i in range(1,6))
                candidate=number(cached[headers['sh_others']]) if 'sh_others' in headers else None
                if matched and candidate is not None:
                    if abs(candidate-residual)>1e-7:raise ValueError(f'Cached other-country share differs from direct source: {code}')
                    others=candidate;others_source=f'Sheet1!{get_column_letter(headers["sh_others"]+1)}{getattr(cached[headers["sh_others"]],"row",0)}'
            record['sh_others']=others;cells['sh_others']=others_source
            total=number(row[cols['total_inward_usd_mn']]);year=number(row[cols['year']]);amounts=[number(row[cols[f'investor_{i}_usd_mn']]) if f'investor_{i}_usd_mn' in cols else None for i in range(1,6)]
            other_amount=total-sum(amounts) if total is not None and all(v is not None for v in amounts) else None
            if other_amount is not None and other_amount<-1e-6:raise ValueError(f'Investor amounts exceed source total: {code}')
            russia_column=next((cols[key] for key in ('russia_share_pct','Russian_Federation_share_pct','investors_russia_share_pct') if key in cols),None)
            russia=number(row[russia_column]) if russia_column is not None else next((record[f'sh_inv_{i}'] for i in range(1,6) if normalized(record[f'inv_{i}']) in ('russia','russianfederation','россия')),None)
            record.update({'investors_year':int(year) if year is not None else None,'investors_total_mln':total,
                           'investors_total_basis':text(row[cols['total_basis']]) if 'total_basis' in cols else None,
                           'investors_reported':number(row[cols['investors_reported']]) if 'investors_reported' in cols else None,
                           'investors_amounts_mln':[*amounts,other_amount],'investors_russia_share_pct':russia,
                           'investors_source_sheet':'fdi','investors_source_book':path.name,'investors_share_unit':'percent',
                           'investors_others_source':others_source})
            records[code]=record;audit.append({'code':code,'row':row_number,'record':record,'cells':cells,'sumPercent':sum(record[f'sh_inv_{i}'] for i in range(1,6))+others})
        missing=[code for code in COUNTRY_CODES if code not in records]
        if missing:raise ValueError('Missing direct investor data for '+', '.join(missing))
    finally:w.close()
    assert hashlib.sha256(path.read_bytes()).hexdigest()==before,'Excel changed during readonly read'
    return records,{'source':str(path),'sha256':before,'workbookUnchanged':True,'units':{'shares':'percent0to100','amounts':'million USD'},'rows':audit,
                    'unheadedColumnsIgnored':'No unheaded Y:AA values are used as country data or Russia shares.'}
