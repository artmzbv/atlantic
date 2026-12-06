import { formatNumber } from '../utils/format';
import digitMaps from './digit_maps.json';
import infraMaps from './infra_maps.json';
import mapAssets from './map_assets.json';
import {
  DIGITAL_MAP_ID,
  HEADER_MAP_ID,
  INFRA_MAP_ID,
  TEMPLATE_COUNTRY,
  TITLE_ID,
} from '../utils/constants/constants';

const bindings = (data) => {
  if (!data || !Object.keys(data).length) return { text: {}, charts: {}, images: {} };
  const text = {};
  const charts = {};
  const images = {};

  if (data.name && data.code !== TEMPLATE_COUNTRY) {
    text[TITLE_ID] = [[`${data.name.toLocaleUpperCase('ru-RU')}: `, '']];
  }
  if (data.gdpGrowth !== undefined) {
    text['p1-8'] = [[`${formatNumber(data.gdpGrowth)}%`, ' рост ВВП']];
  }

  // В бриф попадают только карты, которые существуют для выбранной страны.
  const publicUrl = process.env.PUBLIC_URL || '';
  if (mapAssets.header.includes(data.code)) {
    images[HEADER_MAP_ID] = { url: `${publicUrl}/africa_map/${data.code}.png` };
  }
  if (mapAssets.infrastructure.includes(data.code)) {
    images[INFRA_MAP_ID] = {
      url: `${publicUrl}/africa_infra/${data.code}.png`,
      crop: null,
      aspect: (infraMaps.aspect?.ru || {})[data.code] || 2468 / 2952,
    };
  }
  if (mapAssets.digital.includes(data.code)) {
    images[DIGITAL_MAP_ID] = {
      url: `${publicUrl}/africa_digit/${data.code}.png`,
      aspect: (digitMaps.aspect?.ru || {})[data.code] || 3507 / 2480,
    };
  }
  return { text, charts, images };
};

export default bindings;
