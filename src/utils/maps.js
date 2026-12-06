import infraMaps from '../data/infra_maps.json';

export const slideMapImage = (image, code) => {
  const slide = infraMaps.slide || {};
  if (!image || !(slide.ru || []).includes(code)) return image;
  const aspect = (slide.aspect?.ru || {})[code];
  return {
    ...image,
    url: `${process.env.PUBLIC_URL || ''}/africa_infra_slide/${code}.png`,
    ...(aspect ? { aspect } : {}),
  };
};
