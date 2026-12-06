"""Scoped investor-breakdown import; keep FDI stock/year and all other sections exact."""
import argparse
import hashlib
import json
from pathlib import Path
from investors_source import read_investors
from investors_content import merge_investors,non_investors


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--source',type=Path);p.add_argument('--project-root',type=Path,default=Path(__file__).resolve().parent.parent)
    p.add_argument('--apply',action='store_true');p.add_argument('--audit-out',type=Path,required=True);p.add_argument('--backup-dir',type=Path);args=p.parse_args()
    root=args.project_root.resolve();source=(args.source or root/'data.xlsx').resolve();records,audit=read_investors(source);changes=[]
    for entry in json.loads((root/'src/data/countries/list.json').read_text(encoding='utf-8')):
        code=entry['code'];file=root/f'src/data/countries/{code}.json';before_bytes=file.read_bytes();current=json.loads(before_bytes);result=merge_investors(current,records[code])
        assert non_investors(current)==non_investors(result),f'Unexpected non-investor mutation: {code}'
        for key in ('fdi_stock','fdi_stock_year','fdi_stock_unit','investors_source','investors_source_url','investors_russia_note'):assert current['data'].get(key)==result['data'].get(key),(code,key)
        assert current['text'].get('p1-investors_source')==result['text'].get('p1-investors_source'),code
        if records[code]['investors_russia_share_pct'] is None:assert current['text'].get('p1-investors_russia_note')==result['text'].get('p1-investors_russia_note'),code
        before_hash=hashlib.sha256(before_bytes).hexdigest()
        if args.apply:
            assert hashlib.sha256(file.read_bytes()).hexdigest()==before_hash,f'Concurrent JSON change: {code}'
            if args.backup_dir:args.backup_dir.mkdir(parents=True,exist_ok=True);(args.backup_dir/f'{code}.json').write_bytes(before_bytes)
            file.write_text(json.dumps(result,ensure_ascii=False,indent=1,allow_nan=False)+'\n',encoding='utf-8')
        changes.append({'code':code,'points':len(result['charts']['p1-investors_chart']['categories']),'sourceIndices':result['charts']['p1-investors_chart']['sourceIndices'],
                        'year':records[code]['investors_year'],'sumFraction':sum(result['charts']['p1-investors_chart']['series'][0]['values']),
                        'totalMillionUSD':records[code]['investors_total_mln'],'otherSectionsExact':True,'stockAndSourceFieldsExact':True})
    assert hashlib.sha256(source.read_bytes()).hexdigest()==audit['sha256'],'Source Excel changed';audit.update({'preview':not args.apply,'countries':changes})
    args.audit_out.parent.mkdir(parents=True,exist_ok=True);args.audit_out.write_text(json.dumps(audit,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    print(json.dumps({'preview':not args.apply,'countries':len(changes),'nativeChartPoints':sum(row['points'] for row in changes),'otherSectionsExact':True,'sourceUnchanged':True,'audit':str(args.audit_out)},ensure_ascii=False))


if __name__=='__main__':main()
