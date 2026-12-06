"""Scoped FDI stock/year and latest authored investor-source caption import."""
import argparse
import hashlib
import json
from pathlib import Path
from fdi_stock_source import read_fdi_stock, required_country_codes
from fdi_stock_content import merge_fdi_stock,non_fdi


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--source',type=Path);p.add_argument('--project-root',type=Path,default=Path(__file__).resolve().parent.parent)
    p.add_argument('--apply',action='store_true');p.add_argument('--audit-out',type=Path,required=True);p.add_argument('--backup-dir',type=Path)
    p.add_argument('--only', help='Comma-separated ISO3 codes to refresh')
    args=p.parse_args()
    root=args.project_root.resolve();source=(args.source or root/'data.xlsx').resolve()
    listing = json.loads((root/'src/data/countries/list.json').read_text(encoding='utf-8'))
    codes = required_country_codes(code.strip() for code in args.only.split(',')) if args.only is not None else None
    if codes is not None:
        unlisted = set(codes).difference(entry['code'] for entry in listing)
        if unlisted:
            p.error('Countries absent from the dashboard: ' + ', '.join(sorted(unlisted)))
    records,audit=read_fdi_stock(source, required_codes=codes);rows=[]
    for entry in listing:
        code=entry['code']
        if codes is not None and code not in codes:
            continue
        file=root/f'src/data/countries/{code}.json';before_bytes=file.read_bytes();current=json.loads(before_bytes);result=merge_fdi_stock(current,records[code])
        assert non_fdi(current)==non_fdi(result),f'Unexpected non-FDI mutation: {code}';assert current['charts']==result['charts'],code
        before_hash=hashlib.sha256(before_bytes).hexdigest()
        if args.apply:
            assert hashlib.sha256(file.read_bytes()).hexdigest()==before_hash,f'Concurrent country update: {code}'
            if args.backup_dir:args.backup_dir.mkdir(parents=True,exist_ok=True);(args.backup_dir/f'{code}.json').write_bytes(before_bytes)
            file.write_text(json.dumps(result,ensure_ascii=False,indent=1,allow_nan=False)+'\n',encoding='utf-8')
        rows.append({'code':code,'value':records[code]['fdi_stock'],'year':records[code]['fdi_stock_year'],'display':result['text']['p1-fdi_stock'],
                     'sourceCaption':result['text']['p1-investors_source'],'allOtherFieldsExact':True,'allChartsExact':True})
    assert hashlib.sha256(source.read_bytes()).hexdigest()==audit['sha256'],'Excel changed during import';audit.update({'preview':not args.apply,'countries':rows})
    args.audit_out.parent.mkdir(parents=True,exist_ok=True);args.audit_out.write_text(json.dumps(audit,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    print(json.dumps({'preview':not args.apply,'countries':len(rows),'allOtherFieldsExact':True,'allChartsExact':True,'sourceUnchanged':True,'audit':str(args.audit_out)},ensure_ascii=False))


if __name__=='__main__':main()
