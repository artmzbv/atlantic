"""Convert the supplied WGS84 GeoPackage into the Atlas country boundaries."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import sqlite3
import struct
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'src/data/atlas/geography.json'
ALIASES = {'gambia': 'GMB', 'democraticrepublicofthecongo': 'COD',
           'republicofthecongo': 'COG'}
CONTEXT = {'Western Sahara', 'Bir Tawil'}


def normalized(value):
    value = unicodedata.normalize('NFKD', value).casefold()
    return re.sub('[^a-z0-9]', '', value)


class GeometryReader:
    def __init__(self, blob):
        if blob[:3] != b'GP\x00' or blob[3] & 0x30:
            raise ValueError('Expected a nonempty standard GeoPackage geometry')
        envelope = (blob[3] >> 1) & 7
        if envelope > 4:
            raise ValueError('Invalid geometry envelope')
        order = '<' if blob[3] & 1 else '>'
        if struct.unpack_from(order + 'i', blob, 4)[0] != 4326:
            raise ValueError('Expected EPSG:4326 coordinates')
        self.blob = blob
        self.offset = 8 + [0, 32, 48, 48, 64][envelope]

    def read(self, fmt):
        values = struct.unpack_from(fmt, self.blob, self.offset)
        self.offset += struct.calcsize(fmt)
        return values

    def geometry(self):
        byte_order, = self.read('B')
        if byte_order not in (0, 1):
            raise ValueError('Invalid WKB byte order')
        order = '<' if byte_order else '>'
        kind, = self.read(order + 'I')
        if kind == 1:
            x, y = self.read(order + 'dd')
            if not math.isfinite(x) or not math.isfinite(y) or not -180 <= x <= 180 or not -90 <= y <= 90:
                raise ValueError('Invalid longitude/latitude coordinates')
            return {'type': 'Point', 'coordinates': [round(x, 7), round(y, 7)]}
        count, = self.read(order + 'I')
        if kind == 3:
            rings = []
            for _ in range(count):
                size, = self.read(order + 'I')
                ring = [list(self.read(order + 'dd')) for _ in range(size)]
                if size < 4 or ring[0] != ring[-1]:
                    raise ValueError('An unclosed polygon ring was found')
                if any(not math.isfinite(x) or not math.isfinite(y)
                       or not -180 <= x <= 180 or not -90 <= y <= 90 for x, y in ring):
                    raise ValueError('Invalid longitude/latitude coordinates')
                rings.append([[round(x, 6), round(y, 6)] for x, y in ring])
            return {'type': 'Polygon', 'coordinates': rings}
        if kind == 6:
            polygons = [self.geometry() for _ in range(count)]
            if any(item['type'] != 'Polygon' for item in polygons):
                raise ValueError('Expected polygons inside a MultiPolygon')
            return {'type': 'MultiPolygon', 'coordinates': [p['coordinates'] for p in polygons]}
        raise ValueError(f'Unsupported WKB geometry type: {kind}')


def center_of(geometry):
    polygons = geometry['coordinates'] if geometry['type'] == 'MultiPolygon' else [geometry['coordinates']]
    def area(ring):
        return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:]))
    ring = max((polygon[0] for polygon in polygons), key=lambda r: abs(area(r)))
    twice_area = area(ring)
    if not twice_area:
        raise ValueError('Zero-area polygon')
    return [round(sum((a[i] + b[i]) * (a[0] * b[1] - b[0] * a[1])
                      for a, b in zip(ring, ring[1:])) / (3 * twice_area), 6)
            for i in (0, 1)]


def main(source):
    countries = json.loads((ROOT / 'src/data/countries/list.json').read_text(encoding='utf-8'))
    previous = json.loads(OUTPUT.read_text(encoding='utf-8'))
    regions = {item['code']: item['region'] for item in previous['features']}
    names = {normalized(item[key]): item['code'] for item in countries
             for key in ('nameImf', 'nameWb')}
    names.update(ALIASES)
    found, context = {}, []
    with sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True) as db:
        layers = db.execute('SELECT table_name, column_name, srs_id FROM gpkg_geometry_columns').fetchall()
        if len(layers) != 1 or layers[0][2] != 4326:
            raise ValueError('Expected one WGS84 feature layer')
        layer, column, _ = layers[0]
        quote = lambda value: '"' + value.replace('"', '""') + '"'
        rows = db.execute(f'SELECT NAME, {quote(column)} FROM {quote(layer)} WHERE CONTINENT = ?', ('Africa',))
        for name, blob in rows:
            code = names.get(normalized(name))
            if not code and name not in CONTEXT:
                continue
            reader = GeometryReader(blob)
            geometry = reader.geometry()
            if reader.offset != len(blob):
                raise ValueError(f'Unexpected trailing geometry bytes for {name}')
            if code:
                if code in found:
                    raise ValueError(f'Duplicate country: {code}')
                found[code] = {'code': code, 'region': regions[code],
                               'center': center_of(geometry), 'geometry': geometry}
            else:
                context.append({'name': name, 'geometry': geometry})
    missing = {item['code'] for item in countries} - found.keys()
    if missing:
        raise ValueError(f'Missing countries: {sorted(missing)}')
    result = {'source': source.name, 'layer': layer, 'crs': 'EPSG:4326',
              'sourceSha256': hashlib.sha256(source.read_bytes()).hexdigest(),
              'features': [found[item['code']] for item in countries], 'context': context}
    OUTPUT.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'Imported {len(found)} countries and {len(context)} mainland context areas from {source.name}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    main(parser.parse_args().source)
