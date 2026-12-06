"""Scoped fishing-only import. Excel is read-only and preview is the default."""
import argparse
import hashlib
import json
from pathlib import Path
from fishing_source import read_fishing
from fishing_content import merge_fishing,non_fishing


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source',type=Path)
    p.add_argument('--project-root',type=Path,default=Path(__file__).resolve().parent.parent)
    p.add_argument('--apply',action='store_true')
    p.add_argument('--audit-out',type=Path,required=True)
    p.add_argument('--backup-dir',type=Path)
    args=p.parse_args();root=args.project_root.resolve();source=(args.source or root/'data.xlsx').resolve()
    records,audit=read_fishing(source);rows=[]
    for entry in json.loads((root/'src/data/countries/list.json').read_text(encoding='utf-8')):
        code=entry['code'];path=root/f'src/data/countries/{code}.json';before_bytes=path.read_bytes();current=json.loads(before_bytes)
        result=merge_fishing(current,records[code]);assert non_fishing(current)==non_fishing(result),f'Unexpected non-fishing change: {code}'
        before_hash=hashlib.sha256(before_bytes).hexdigest()
        if args.apply:
            assert hashlib.sha256(path.read_bytes()).hexdigest()==before_hash,f'Concurrent JSON edit: {code}'
            if args.backup_dir:args.backup_dir.mkdir(parents=True,exist_ok=True);(args.backup_dir/f'{code}.json').write_bytes(before_bytes)
            path.write_text(json.dumps(result,ensure_ascii=False,indent=1,allow_nan=False)+'\n',encoding='utf-8')
        rows.append({'code':code,'catchChart':records[code]['fishing_catch_available'],'processedChart':records[code]['fishing_processed_available'],
                     'otherSectionsExact':True,'beforeSha256':before_hash})
    assert hashlib.sha256(source.read_bytes()).hexdigest()==audit['sha256'],'Source workbook changed'
    audit.update({'preview':not args.apply,'countries':rows});args.audit_out.parent.mkdir(parents=True,exist_ok=True)
    args.audit_out.write_text(json.dumps(audit,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    print(json.dumps({'preview':not args.apply,'countries':len(rows),'catchCharts':sum(row['catchChart'] for row in rows),
                      'processedCharts':sum(row['processedChart'] for row in rows),'sourceUnchanged':True,'otherSectionsExact':True,'audit':str(args.audit_out)},ensure_ascii=False))


if __name__=='__main__':main()
