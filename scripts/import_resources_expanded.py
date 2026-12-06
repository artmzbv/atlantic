"""Update only USA/CHN resource blocks; Excel and other country files stay unchanged."""
import argparse
import hashlib
import json
from pathlib import Path
from resources_source import read_resources, audit_resources
from selected_country_content import build_current_resources, merge_resources, resources_data_key, resources_text_key
import import_gdp as legacy


def outside_resources(value):
    result = dict(value)
    result['data'] = {k:v for k,v in value.get('data',{}).items() if not resources_data_key(k)}
    result['text'] = {k:v for k,v in value.get('text',{}).items() if not resources_text_key(k)}
    result['charts'] = {k:v for k,v in value.get('charts',{}).items() if k != 'p1-top_com_chart'}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path)
    parser.add_argument('--project-root', type=Path, default=Path(__file__).resolve().parent.parent)
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--audit-out', type=Path, required=True)
    parser.add_argument('--backup-dir', type=Path)
    args = parser.parse_args()
    root = args.project_root.resolve()
    source = (args.source or root/'data.xlsx').resolve()
    source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
    records = read_resources(source)
    audit = audit_resources(source)
    directory = root/'src/data/countries'
    untouched = {file.name:hashlib.sha256(file.read_bytes()).hexdigest() for file in directory.glob('*.json')
                 if file.stem not in ('USA','CHN')}
    rows = []
    for code in ('USA','CHN'):
        record = records[code]
        assert record['resources_selected_count']==20, code
        file = directory/f'{code}.json'
        before_bytes = file.read_bytes()
        before = json.loads(before_bytes)
        chart,text = build_current_resources(record,legacy)
        assert len(chart['categories'])==len(chart['series'][0]['values'])==20, code
        result = merge_resources(before,{'data':record,'text':text,'charts':{'p1-top_com_chart':chart}})
        assert outside_resources(result)==outside_resources(before), f'Unexpected other-section change: {code}'
        if args.apply:
            assert file.read_bytes()==before_bytes, f'Concurrent country write: {code}'
            if args.backup_dir:
                args.backup_dir.mkdir(parents=True,exist_ok=True)
                (args.backup_dir/f'{code}.json').write_bytes(before_bytes)
            file.write_text(json.dumps(result,ensure_ascii=False,indent=1,allow_nan=False)+'\n',encoding='utf-8')
        rows.append({'code':code,'categories':chart['categories'],'values':chart['series'][0]['values'],
                     'worldRanks':[record[f'top_com_{i}_rank'] for i in range(1,21)],'allOtherFieldsExact':True})
    assert all(hashlib.sha256((directory/name).read_bytes()).hexdigest()==value for name,value in untouched.items()), 'Other country changed'
    assert hashlib.sha256(source.read_bytes()).hexdigest()==source_hash, 'Workbook changed'
    audit.update({'preview':not args.apply,'sourceSha256':source_hash,'sourceUnchanged':True,'updatedCountries':rows,
                  'allOtherFieldsExact':True,'otherCountryFilesByteExact':True})
    args.audit_out.parent.mkdir(parents=True,exist_ok=True)
    args.audit_out.write_text(json.dumps(audit,ensure_ascii=False,indent=2,allow_nan=False)+'\n',encoding='utf-8')
    print(json.dumps({'preview':not args.apply,'countries':2,'chartPoints':40,'sourceUnchanged':True,
                      'allOtherFieldsExact':True,'otherCountryFilesByteExact':True,'audit':str(args.audit_out)},ensure_ascii=False))


if __name__=='__main__':main()
