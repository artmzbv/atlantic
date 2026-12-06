"""Read the latest explicit percent-of-GDP FDI stock observation from fdi_s."""
import hashlib
import math
from pathlib import Path
import re
from urllib.parse import urlparse
import openpyxl
from openpyxl.utils.cell import get_column_letter
from education_source import COUNTRY_ALIASES, normalized
from import_countries import COUNTRY_CODES, ISO3, normalize as normalize_country


def value(cell):
    raw=cell.value
    return raw if cell.data_type not in ('e','f') and isinstance(raw,(int,float)) and not isinstance(raw,bool) and math.isfinite(raw) else None


def country_code(raw):
    return ISO3.get(normalize_country(raw)) or COUNTRY_ALIASES.get(normalized(raw))


def required_country_codes(required_codes):
    if required_codes is None:
        return COUNTRY_CODES
    if isinstance(required_codes, str):
        raise TypeError('required_codes must be a collection of ISO3 codes')
    codes = tuple(dict.fromkeys(str(code).upper() for code in required_codes))
    unknown = [code for code in codes if code not in COUNTRY_CODES]
    if unknown:
        raise ValueError('Unknown required countries: ' + ', '.join(unknown))
    return codes


def percentage_columns(row):
    columns = []
    for index, cell in enumerate(row):
        header = str(cell.value or '').strip()
        match = re.fullmatch(r'(\d{4})_Percentage_of_Gross_Domestic_Product_Value', header)
        match = match or re.fullmatch(r'(?:inward_)?FDI_stock_GDP_%_(20\d{2})', header)
        if match:
            columns.append((int(match.group(1)), index, header))
    return columns


def read_fdi_stock(path, required_codes=None):
    path=Path(path);before=hashlib.sha256(path.read_bytes()).hexdigest();w=openpyxl.load_workbook(path,read_only=True,data_only=True)
    try:
        s=w['fdi_s'];rows=list(s.iter_rows())
        heading = next(((index, row, percentage_columns(row)) for index, row in enumerate(rows[:30])
                        if percentage_columns(row)), None)
        if heading is None:raise ValueError('No explicit percent-of-GDP FDI source headers; preserving country data')
        header_index, headers, columns = heading
        data_rows = rows[header_index + 1:]
        country_column=next((i for i,c in enumerate(headers) if c.value=='Economy_Label'),None)
        inferred_country_column = country_column is None
        if country_column is None:
            candidates = [(len({country_code(row[index].value) for row in data_rows
                                if country_code(row[index].value)}), index)
                          for index in range(len(headers)) if index not in {column for _, column, _ in columns}]
            matches = sorted((count, index) for count, index in candidates if count)
            if not matches or len(matches) > 1 and matches[-1][0] == matches[-2][0]:
                raise ValueError('No unambiguous country column under explicit percent-of-GDP FDI headers')
            country_column = matches[-1][1]
        source_cell=None;source_url=None
        for number,row in enumerate(rows,1):
            if str(row[0].value or '').strip().lower().rstrip(':')=='source':
                for index,cell in enumerate(row[1:],1):
                    candidate=str(cell.value or '').strip();parsed=urlparse(candidate)
                    if parsed.scheme in ('https','http') and parsed.netloc:source_url=candidate;source_cell=f'fdi_s!{get_column_letter(index+1)}{number}';break
        provider='UNCTAD' if source_url and (urlparse(source_url).hostname or '').endswith('unctad.org') else urlparse(source_url).hostname if source_url else None
        records={};audit=[]
        for row_number,row in enumerate(data_rows,header_index + 2):
            code=country_code(row[country_column].value)
            if not code:continue
            if code in records:raise ValueError(f'Duplicate FDI stock source row: {code}')
            selected=next(((year,column,header,value(row[column])) for year,column,header in sorted(columns,reverse=True) if value(row[column]) is not None),None)
            if selected:
                year,column,header,number=selected
                if '%' in (row[column].number_format or ''):raise ValueError(f'Ambiguous fraction-format value under percentage-point header: {code}')
                record={'fdi_stock':number,'fdi_stock_year':year,'fdi_stock_unit':'percent-gdp','fdi_stock_source':provider,
                        'fdi_stock_source_url':source_url,'fdi_stock_source_sheet':'fdi_s','fdi_stock_source_book':path.name,
                        'fdi_stock_source_cell':f'fdi_s!{get_column_letter(column+1)}{row_number}',
                        'fdi_stock_year_header':header,'fdi_stock_number_format':row[column].number_format}
            else:record={'fdi_stock':None,'fdi_stock_year':None,'fdi_stock_unit':'percent-gdp','fdi_stock_source':provider,
                         'fdi_stock_source_url':source_url,'fdi_stock_source_sheet':'fdi_s','fdi_stock_source_book':path.name,
                         'fdi_stock_source_cell':None,'fdi_stock_year_header':None,'fdi_stock_number_format':None}
            records[code]=record;audit.append({'code':code,'country':row[country_column].value,'row':row_number,'record':record})
        missing=[code for code in required_country_codes(required_codes) if code not in records]
        if missing:raise ValueError('Missing FDI country source rows: '+', '.join(missing))
    finally:w.close()
    if hashlib.sha256(path.read_bytes()).hexdigest() != before:
        raise ValueError('Excel changed during readonly FDI read')
    return records,{'source':str(path),'sha256':before,'workbookUnchanged':True,'unit':'Percent of GDP as raw percentage points, no multiplication or division by 100',
                    'sourceUrlCell':source_cell,'sourceUrl':source_url,'countryColumn':get_column_letter(country_column+1),
                    'countryColumnInferredFromAliases':inferred_country_column,
                    'missingCountries':[code for code in COUNTRY_CODES if code not in records],'rows':audit}
