import features from '../data/worldMap.json';
import { arialTextWidth } from './templateTextFit';

export const WORLD_MAP_ID = 'p2-infra_map';
const byCode = new Map(features.filter(feature => feature.code).map(feature => [feature.code, feature]));
const worldWidth = 360;
const rad = Math.PI / 180;
const waterColor = '#8DB2D6';
const labelColor = '#7F7F7F';
const mapCountryNames = { GBR: 'Великобритания', LAO: 'Лаос' };
// Цвета из world_map.qml. Белая заливка относится к выбранной стране.
const countryStyle = {
  land: '#E3E3E3',
  selected: '#FFFFFF',
  border: '#232323',
  borderWidth: .26 * 96 / 25.4,
  borderJoin: 'bevel',
};


const escape = (text) => String(text).replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
}[char]));
const number = (value) => Number(value.toFixed(5));
const wrap = (longitude) => ((longitude + 180) % worldWidth + worldWidth) % worldWidth - 180;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const rotate = (x, y, angle) => {
  const cos = Math.cos(angle * rad);
  const sin = Math.sin(angle * rad);
  return [x * cos - y * sin, x * sin + y * cos];
};

export const worldMapSlot = (layout, code) => layout?.templateId === 'template_3' && byCode.has(code)
  ? layout.sheets[0]?.elements.find(element => element.id === WORLD_MAP_ID) : undefined;

export const initialMapView = (code, width, height) => {
  const [west, north, east, south] = byCode.get(code).focus;
  return {
    x: wrap((west + east) / 2),
    y: (north + south) / 2,
    scale: Math.min(width * .78 / Math.max(east - west, .012), height * .78 / Math.max(south - north, .012)),
    angle: 0,
    borders: true,
    labels: true,
  };
};

export const panMap = (view, dx, dy) => {
  const [x, y] = rotate(dx / view.scale, dy / view.scale, -view.angle);
  return { ...view, x: wrap(view.x - x), y: clamp(view.y - y, -180, 180) };
};

export const zoomMap = (view, factor, initialScale) => ({
  ...view,
  scale: clamp(view.scale * factor, Math.min(initialScale * .12, 1), initialScale * 24),
});

export const rotateMap = (view, degrees) => ({ ...view, angle: wrap(view.angle + degrees) });

const viewBoxFor = ({ x, y, angle, scale }, width, height) => {
  const [dx, dy] = rotate(width / 2, height / 2, -angle);
  const [otherX, otherY] = rotate(width / 2, -height / 2, -angle);
  const sx = Math.max(Math.abs(dx), Math.abs(otherX)) / scale;
  const sy = Math.max(Math.abs(dy), Math.abs(otherY)) / scale;
  return [x - sx, y - sy, x + sx, y + sy];
};

const ringPoints = new WeakMap();
const ringsFor = (part) => {
  if (!ringPoints.has(part)) {
    ringPoints.set(part, part[4].split('Z').filter(Boolean).map(ring => (
      ring.slice(1).split(' ').map(point => point.split(',').map(Number))
    )));
  }
  return ringPoints.get(part);
};

const segmentMeetsLabel = (x1, y1, x2, y2, halfWidth, halfHeight) => {
  const x = (x1 + x2) / 2;
  const y = (y1 + y2) / 2;
  const dx = (x2 - x1) / 2;
  const dy = (y2 - y1) / 2;
  return Math.abs(x) <= halfWidth + Math.abs(dx)
    && Math.abs(y) <= halfHeight + Math.abs(dy)
    && Math.abs(x * dy - y * dx) <= halfWidth * Math.abs(dy) + halfHeight * Math.abs(dx);
};

const labelFitsPart = (part, x, y, { halfWidth, halfHeight, extentX, extentY, cos, sin }) => {
  const left = x - extentX;
  const right = x + extentX;
  const top = y - extentY;
  const bottom = y + extentY;
  if (left < part[0] || top < part[1] || right > part[2] || bottom > part[3]) return false;

  let inside = false;
  for (const ring of ringsFor(part)) {
    for (let index = 0, prior = ring.length - 1; index < ring.length; prior = index, index += 1) {
      const [x1, y1] = ring[prior];
      const [x2, y2] = ring[index];
      if ((y1 > y) !== (y2 > y) && x < x1 + (x2 - x1) * (y - y1) / (y2 - y1)) inside = !inside;
      if ((x1 < left && x2 < left) || (x1 > right && x2 > right)
        || (y1 < top && y2 < top) || (y1 > bottom && y2 > bottom)) continue;
      const dx1 = x1 - x;
      const dy1 = y1 - y;
      const dx2 = x2 - x;
      const dy2 = y2 - y;
      if (segmentMeetsLabel(
        dx1 * cos - dy1 * sin, dx1 * sin + dy1 * cos,
        dx2 * cos - dy2 * sin, dx2 * sin + dy2 * cos, halfWidth, halfHeight,
      )) return false;
    }
  }
  // With no boundary crossing, the whole rectangle is on the same side as its center.
  return inside;
};

const labelDimensions = (text, size, view) => {
  const halfWidth = arialTextWidth(text, size, false) / 2 + 3;
  const halfHeight = size * .59 + 3;
  const cos = Math.cos(view.angle * rad);
  const sin = Math.sin(view.angle * rad);
  return {
    halfWidth,
    halfHeight,
    extentX: (Math.abs(cos) * halfWidth + Math.abs(sin) * halfHeight) / view.scale,
    extentY: (Math.abs(sin) * halfWidth + Math.abs(cos) * halfHeight) / view.scale,
    cos: cos * view.scale,
    sin: sin * view.scale,
  };
};

const labelGrid = [.5, .34, .66, .18, .82];
const edgeLabelGrid = [...labelGrid, .26, .74, .10, .90, .42, .58, .02, .98];
const minimumLabelSize = 8;

const placeNeighborLabel = (feature, visible, shift, view, width, height, bounds) => {
  const [left, top, right, bottom] = bounds;
  const text = (mapCountryNames[feature.code] || feature.name).toLocaleUpperCase('ru-RU');
  const focus = feature.focus || visible[0];
  const size = number(clamp(8 + Math.sqrt((focus[2] - focus[0]) * (focus[3] - focus[1])) * .28, 8, 23));
  const parts = visible.slice().sort((a, b) => ((b[2] - b[0]) * (b[3] - b[1])) - ((a[2] - a[0]) * (a[3] - a[1])));
  const sizes = new Set([size, number(Math.max(minimumLabelSize, size * .84)), number(Math.max(minimumLabelSize, size * .70))]);
  const attempts = [
    ...Array.from(sizes, fontSize => ({ fontSize, grid: labelGrid })),
    { fontSize: minimumLabelSize, grid: edgeLabelGrid },
  ];
  for (const { fontSize, grid } of attempts) {
    const fit = labelDimensions(text, fontSize, view);
    for (const part of parts) {
      const [west, north, east, south] = part;
      const minX = Math.max(west + shift + fit.extentX, left);
      const maxX = Math.min(east + shift - fit.extentX, right);
      const minY = Math.max(north + fit.extentY, top);
      const maxY = Math.min(south - fit.extentY, bottom);
      if (minX > maxX || minY > maxY) continue;
      for (const fy of grid) {
        for (const fx of grid) {
          const x = minX + (maxX - minX) * fx;
          const y = minY + (maxY - minY) * fy;
          const [px, py] = rotate((x - view.x) * view.scale, (y - view.y) * view.scale, view.angle);
          const cx = width / 2 + px;
          const cy = height / 2 + py;
          const box = [cx - fit.halfWidth, cy - fit.halfHeight, cx + fit.halfWidth, cy + fit.halfHeight];
          if (box[0] < 2 || box[2] > width - 2 || box[1] < 2 || box[3] > height - 2) continue;
          if (labelFitsPart(part, x - shift, y, fit)) {
            return { x: cx, y: cy + fontSize * .37, text, size: fontSize, box, color: labelColor };
          }
        }
      }
    }
  }
  return null;
};


const labelsFor = (labels) => {
  const taken = [];
  return labels.filter(({ box }) => {
    if (taken.some(other => !(box[0] > other[2] || box[2] < other[0] || box[1] > other[3] || box[3] < other[1]))) return false;
    taken.push(box);
    return true;
  });
};

const withMapLabels = ({ svg, labels }) => {
  if (!labels.length) return svg;
  const text = labels.map(({ x, y, text, size }) => '<text x="' + number(x) + '" y="' + number(y)
    + '" font-size="' + size + '">' + escape(text) + '</text>').join('');
  return svg.slice(0, -6)
    + '<g font-family="Arial, sans-serif" fill="' + labelColor + '" text-anchor="middle">' + text + '</g></svg>';
};

const renderWorldMap = (country, width, height, inputView) => {
  const view = inputView || initialMapView(country.code, width, height);
  const bounds = viewBoxFor(view, width, height);
  const [left, top, right, bottom] = bounds;
  const paths = { land: [], selected: [] };
  const labels = [];
  const firstRepeat = Math.ceil((left - 180) / worldWidth);
  const lastRepeat = Math.floor((right + 180) / worldWidth);
  for (const feature of features) {
    const selected = feature.code === country.code;
    for (let repeat = firstRepeat; repeat <= lastRepeat; repeat += 1) {
      const shift = repeat * worldWidth;
      const visible = feature.parts.filter(([x1, y1, x2, y2]) => (
        x1 + shift <= right && x2 + shift >= left && y1 <= bottom && y2 >= top
      ));
      if (!visible.length) continue;
      const shape = '<path transform="translate(' + shift + ' 0)" d="'
        + visible.map(part => part[4]).join('') + '"/>';
      paths[selected ? 'selected' : 'land'].push(shape);

      if (view.labels && !selected) {
        const label = placeNeighborLabel(feature, visible, shift, view, width, height, bounds);
        if (label) labels.push(label);
      }
    }
  }
  labels.sort((a, b) => b.size - a.size);
  const transform = [
    'translate(' + width / 2 + ' ' + height / 2 + ')',
    'rotate(' + number(view.angle) + ')',
    'scale(' + number(view.scale) + ')',
    'translate(' + -number(view.x) + ' ' + -number(view.y) + ')',
  ].join(' ');
  // Stroke is expressed in projected coordinates so the same width renders in Office.
  const stroke = view.borders
    ? ' stroke="' + countryStyle.border + '" stroke-width="' + (countryStyle.borderWidth / view.scale).toFixed(9) + '"'
    : '';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height
    + '" viewBox="0 0 ' + width + ' ' + height + '" overflow="hidden" role="img">'
    + '<title>' + escape(country.name) + '</title>'
    + '<rect width="100%" height="100%" fill="' + waterColor + '"/>'
    + '<g transform="' + transform + '" fill-rule="evenodd" stroke-linejoin="' + countryStyle.borderJoin + '">'
    + '<g fill="' + countryStyle.land + '"' + stroke + '>' + paths.land.join('') + '</g>'
    + '<g fill="' + countryStyle.selected + '"' + stroke + '>' + paths.selected.join('') + '</g>'
    + '</g></svg>';
  return { svg, labels: labelsFor(labels) };
};

export const worldMapSvg = (country, width, height, view) => withMapLabels(renderWorldMap(country, width, height, view));

export const mapSvgUrl = (svg) => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);

export const worldMapContent = (content, country, layout, view, { editableLabels = false } = {}) => {
  const slot = worldMapSlot(layout, country.code);
  if (!slot) return content;
  const [, , width, height] = slot.box;
  const snapshot = renderWorldMap(country, width, height, view);
  const svg = editableLabels ? snapshot.svg : withMapLabels(snapshot);
  const image = { url: mapSvgUrl(svg), svg, width, height, crop: null, worldMap: true };
  if (editableLabels) image.mapLabels = snapshot.labels;
  return { ...content, images: { ...content.images, [slot.id]: image } };
};