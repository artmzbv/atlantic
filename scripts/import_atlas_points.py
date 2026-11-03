"""Prepare a GeoPackage point layer for the Atlas layer catalog."""
import argparse
import json
from pathlib import Path
import sqlite3
from import_atlas_map import GeometryReader, ROOT


def main(source, output):
    with sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True) as db:
        db.row_factory = sqlite3.Row
        layers = db.execute('SELECT * FROM gpkg_geometry_columns').fetchall()
        if len(layers) != 1 or layers[0]['srs_id'] != 4326 or layers[0]['geometry_type_name'] != 'POINT':
            raise ValueError('Expected one WGS84 point layer')
        layer = layers[0]
        table = layer['table_name'].replace('"', '""')
        features = []
        for row in db.execute(f'SELECT * FROM "{table}"'):
            properties = dict(row)
            reader = GeometryReader(properties.pop(layer['column_name']))
            geometry = reader.geometry()
            if geometry['type'] != 'Point' or reader.offset != len(reader.blob):
                raise ValueError('Invalid point geometry')
            features.append({'type': 'Feature', 'id': properties.pop('fid'),
                             'properties': properties, 'geometry': geometry})
    countries = json.loads((ROOT / 'src/data/countries/list.json').read_text(encoding='utf-8'))
    if {feature['properties']['ISO3'] for feature in features} != {item['code'] for item in countries}:
        raise ValueError('Capital country codes differ from the dashboard countries')
    if len(features) != len(countries):
        raise ValueError('Expected one capital per country')
    result = {'type': 'FeatureCollection', 'source': source.name, 'features': features}
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'Prepared {len(features)} capitals from {source.name}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    arguments = parser.parse_args()
    main(arguments.source, arguments.output)
