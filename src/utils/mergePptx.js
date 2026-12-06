// «Все страны одним PPTX»: файлы стран (exportSheet – листы дашборда,
// exportSlide – слайд) сливаются в одну презентацию в порядке стран.
//
// Первый файл – основа: его мастер, макеты, тема, заметки-мастер, свойства
// остаются как есть. Из каждого следующего файла переносятся только слайды
// (по sldIdLst) и всё, на что они ссылаются: диаграммы (chart, chartEx) с
// таблицами данных и стилями, картинки, теги. Макет слайда не копируется –
// слайд ставится на тот же макет основы (байт в байт тот же шаблон языка),
// заметки отбрасываются. Части получают новые имена (slideN, chartN,
// chartExN, colorsN, styleN, Microsoft_Excel_WorksheetN, imageN), связи –
// новые пути, типы содержимого – свои записи. Одинаковые картинки шаблона
// (иконки, логотипы) хранятся один раз. Таблицы данных и стили диаграмм не
// делятся: правка данных одной диаграммы в PowerPoint не должна задевать
// другую.
//
// Содержимое частей переносится байтами, без разбора XML: r:id внутри
// слайда и диаграммы остаются прежними, потому что файл связей части
// копируется целиком (меняются только Target). Разбираются только связи,
// [Content_Types].xml и presentation.xml, а с offSlide – и XML слайдов:
// фигуры целиком за краем слайда снимаются вместе со своими связями.
//
// В конце (prune) из пакета уходит всё, до чего нельзя дойти по связям от
// _rels/.rels: в выгрузке листа это диаграммы и картинки вариантов листа 1
// и листа 3 шаблона, которые keepOnlyPages (exportPptx.js) оставляет.
// Помощники parse / serialize / MIME здесь свои, чтобы файл не тянул макет
// листа из exportPptx.js.

import JSZip from 'jszip';

const MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const NS_CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
const NS_P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main';
const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const NS_XMLNS = 'http://www.w3.org/2000/xmlns/';
const SECTION_URI = '{521415D9-36F7-43E2-AB2F-B90AF26B5E84}';
const REL_SLIDE = `${NS_R}/slide`;
const REL_LAYOUT = `${NS_R}/slideLayout`;
const SLIDE_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
const EMU_PER_PT = 12700;
// ссылка цветом своего текста, а не гиперссылок темы (так в шаблоне листа)
const TEXT_COLOR_LINK = '<a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}">'
  + '<ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/>'
  + '</a:ext></a:extLst>';

const TYPES = '[Content_Types].xml';
const ROOT_RELS = '_rels/.rels';
const PRES = 'ppt/presentation.xml';
const PRES_RELS = 'ppt/_rels/presentation.xml.rels';
const APP = 'docProps/app.xml';

// Связи на общие части шаблона: в копию не идут, слайд встаёт на ту же
// часть основы (после проверки, что она та же).
const SHARED = new Set(['slideLayout', 'slideMaster', 'theme', 'notesMaster', 'handoutMaster']);
// Заметки слайда в общий файл не идут: на них нет r:id в XML слайда.
const DROPPED = new Set(['notesSlide']);
// Комментариям нужны авторы презентации (commentAuthors.xml / authors.xml):
// в выгрузках их нет, а молча потерять или сломать их нельзя.
const UNSUPPORTED = new Set(['comments', 'commentAuthors', 'authors']);
// Связи слайда, которые держит только фигура (r:id / r:embed в её XML):
// фигуру сняли – связь и её часть уходят вместе с ней.
const BY_SHAPE = new Set(['chart', 'chartEx', 'image', 'hyperlink', 'oleObject', 'package',
  'video', 'audio', 'media']);
const SHAPES = new Set(['sp', 'grpSp', 'graphicFrame', 'pic', 'cxnSp', 'contentPart']);

const parse = (xml) => new DOMParser().parseFromString(xml, 'application/xml');
const serialize = (doc) => new XMLSerializer().serializeToString(doc);
const elements = (node) => Array.from(node.childNodes).filter((item) => item.nodeType === 1);
const own = (node, ns, name) => elements(node).find(
  (item) => item.namespaceURI === ns && item.localName === name,
) || null;
const relationships = (doc) => elements(doc.documentElement)
  .filter((node) => node.localName === 'Relationship');
const kindOf = (type) => String(type || '').slice(String(type || '').lastIndexOf('/') + 1);

const dirOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
const fileOf = (path) => path.slice(path.lastIndexOf('/') + 1);
const relsPathOf = (path) => (path === '' ? ROOT_RELS
  : `${dirOf(path) ? `${dirOf(path)}/` : ''}_rels/${fileOf(path)}.rels`);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const extOf = (path) => {
  const file = fileOf(path);
  const dot = file.lastIndexOf('.');
  return dot < 0 ? '' : file.slice(dot + 1).toLowerCase();
};

// Target связи → имя части в пакете («../charts/chart3.xml» из ppt/slides).
const resolve = (fromDir, target) => {
  const raw = target.startsWith('/') ? target.slice(1) : `${fromDir ? `${fromDir}/` : ''}${target}`;
  const out = [];
  raw.split('/').forEach((part) => {
    if (!part || part === '.') return;
    if (part === '..') out.pop();
    else out.push(part);
  });
  return out.join('/');
};

// Имя части → Target относительно папки другой части.
const relative = (fromDir, path) => {
  const from = fromDir ? fromDir.split('/') : [];
  const to = path.split('/');
  while (from.length && to.length > 1 && from[0] === to[0]) {
    from.shift();
    to.shift();
  }
  return [...from.map(() => '..'), ...to].join('/');
};

// Корень имени новой части: «chartEx1_s1.xml» → chartEx, «chart13_data.xlsx»
// → Microsoft_Excel_Worksheet (так называет книги сам PowerPoint).
const prefixOf = (dir, stem, ext) => {
  if (dir === 'ppt/slides') return 'slide';
  if (dir === 'ppt/media') return 'image';
  if (dir === 'ppt/embeddings' && /^xlsx?$|^xlsm$|^xlsb$/.test(ext)) return 'Microsoft_Excel_Worksheet';
  if (dir === 'ppt/charts') {
    const known = ['chartEx', 'chart', 'colors', 'style'].find((name) => stem.startsWith(name));
    if (known) return known;
  }
  if (dir === 'ppt/drawings') return 'drawing';
  if (dir === 'ppt/tags') return 'tag';
  return stem.replace(/(_s\d+)+$/, '').replace(/\d+$/, '') || 'part';
};

// FNV-1a: общий ключ для одинаковых картинок; совпадение потом
// подтверждается побайтно. crypto.subtle не годится: на http (не localhost)
// его в браузере нет.
const hashBytes = (bytes) => {
  let hash = 0x811c9dc5;
  for (let index = 0; index < bytes.length; index += 1) {
    hash ^= bytes[index];
    hash = Math.imul(hash, 0x01000193);
  }
  return `${bytes.length}:${(hash >>> 0).toString(16)}`;
};
const sameBytes = (a, b) => {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) if (a[index] !== b[index]) return false;
  return true;
};

const randomUint = () => Math.floor(Math.random() * 0xfffffffe) + 1;
const hex = (count) => Array.from({ length: count },
  () => Math.floor(Math.random() * 16).toString(16)).join('').toUpperCase();
// GUID раздела: crypto.randomUUID есть только в защищённом контексте
const guid = () => `{${hex(8)}-${hex(4)}-4${hex(3)}-${'89AB'[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}}`;

const toZip = async (input) => (input instanceof JSZip ? input : JSZip.loadAsync(input));

const typeIndex = (doc) => {
  const overrides = new Map();
  const defaults = new Map();
  elements(doc.documentElement).forEach((node) => {
    if (node.localName === 'Override') overrides.set(node.getAttribute('PartName').toLowerCase(), node);
    if (node.localName === 'Default') defaults.set(node.getAttribute('Extension').toLowerCase(), node);
  });
  return { doc, overrides, defaults };
};

const slideList = async (zip) => {
  const pres = parse(await zip.file(PRES).async('string'));
  const rels = parse(await zip.file(PRES_RELS).async('string'));
  const byId = new Map(relationships(rels).map((rel) => [rel.getAttribute('Id'), rel]));
  const list = own(pres.documentElement, NS_P, 'sldIdLst');
  const slides = list ? elements(list).map((node) => {
    const rel = byId.get(node.getAttributeNS(NS_R, 'id'));
    if (!rel) throw new Error(`в presentation.xml нет связи слайда ${node.getAttribute('id')}`);
    return { id: Number(node.getAttribute('id')), path: resolve('ppt', rel.getAttribute('Target')) };
  }) : [];
  return { pres, rels, slides };
};

const sizeOf = (pres) => {
  const size = own(pres.documentElement, NS_P, 'sldSz');
  return size ? `${size.getAttribute('cx')}x${size.getAttribute('cy')}` : '';
};

// Рамка фигуры в координатах родителя (EMU): у группы – grpSpPr, у рамки
// диаграммы – свой p:xfrm, у остальных – spPr.
const frameOf = (node) => {
  let xfrm = null;
  if (node.localName === 'grpSp') xfrm = own(own(node, NS_P, 'grpSpPr') || node, NS_A, 'xfrm');
  else if (node.localName === 'graphicFrame') xfrm = own(node, NS_P, 'xfrm');
  else xfrm = own(own(node, NS_P, 'spPr') || node, NS_A, 'xfrm');
  return xfrm;
};
const pairOf = (xfrm, name, a, b) => {
  const item = xfrm && own(xfrm, NS_A, name);
  return item ? [Number(item.getAttribute(a)), Number(item.getAttribute(b))] : null;
};

// Фигуры целиком за краем слайда снимаются: в шаблоне листа за краем
// запаркованы альтернативы блоков (Джибути, Лесото, ж/д…), в общем файле
// они ни к чему. Фигура, которая лишь выступает за край (фон слайда под
// обрез), остаётся. Судится каждая фигура, а не группа: у запаркованной
// группы часть детей импорт уже переставил на лист (график «Импорт
// России» у Гамбии), а рамка группы осталась за краем. Группа уходит,
// когда в ней не осталось фигур. Возвращает r:id, на которые ещё
// ссылается слайд.
const dropOffSlide = (doc, width, height, shouldDrop = () => true) => {
  const tree = doc.getElementsByTagNameNS(NS_P, 'spTree')[0];
  // фигура в mc:AlternateContent: рамка – у варианта Choice
  const shapeOf = (node) => (node.namespaceURI === NS_MC && node.localName === 'AlternateContent'
    ? elements(own(node, NS_MC, 'Choice') || node).find((item) => SHAPES.has(item.localName))
    : node);
  const visit = (parent, [dx, dy, sx, sy]) => {
    elements(parent).forEach((node) => {
      const shape = shapeOf(node);
      if (!shape || !SHAPES.has(shape.localName)) return;
      const xfrm = frameOf(shape);
      const off = pairOf(xfrm, 'off', 'x', 'y');
      const ext = pairOf(xfrm, 'ext', 'cx', 'cy');
      if (!off || !ext) return;
      const x = dx + off[0] * sx;
      const y = dy + off[1] * sy;
      if (shape.localName === 'grpSp') {
        const chOff = pairOf(xfrm, 'chOff', 'x', 'y') || off;
        const chExt = pairOf(xfrm, 'chExt', 'cx', 'cy') || ext;
        const gx = chExt[0] ? ext[0] / chExt[0] : 1;
        const gy = chExt[1] ? ext[1] / chExt[1] : 1;
        const hadShapes = elements(shape).some((item) => SHAPES.has((shapeOf(item) || item).localName));
        visit(shape, [x - chOff[0] * gx * sx, y - chOff[1] * gy * sy, sx * gx, sy * gy]);
        if ((hadShapes || shouldDrop(shape)) && !elements(shape).some((item) => SHAPES.has((shapeOf(item) || item).localName))) {
          parent.removeChild(node);
        }
        return;
      }
      if ((x + ext[0] * sx <= 0 || y + ext[1] * sy <= 0 || x >= width || y >= height) && shouldDrop(shape)) {
        parent.removeChild(node);
      }
    });
  };
  if (tree) visit(tree, [0, 0, 1, 1]);
  const refs = new Set();
  Array.from(doc.getElementsByTagName('*')).forEach((node) => {
    Array.from(node.attributes || []).forEach((attribute) => {
      if (attribute.namespaceURI === NS_R) refs.add(attribute.value);
    });
  });
  return refs;
};

// Связи, которые держала только снятая фигура, – из файла связей слайда.
const dropUnusedRels = (rels, refs) => {
  relationships(rels).forEach((rel) => {
    if (!refs.has(rel.getAttribute('Id')) && BY_SHAPE.has(kindOf(rel.getAttribute('Type')))) {
      rel.parentNode.removeChild(rel);
    }
  });
};

const cleanSlideParts = async (zip, slides, width, height, shouldDrop) => {
  if (!(width > 0 && height > 0)) return;
  await Promise.all(slides.map(async ({ path }) => {
    const doc = parse(await zip.file(path).async('string'));
    const refs = dropOffSlide(doc, width, height, shouldDrop);
    zip.file(path, serialize(doc));
    const relsPath = relsPathOf(path);
    const relsFile = zip.file(relsPath);
    if (!relsFile) return;
    const rels = parse(await relsFile.async('string'));
    dropUnusedRels(rels, refs);
    zip.file(relsPath, serialize(rels));
  }));
};

export const removeOffSlideDrafts = async (zip) => {
  const { pres, slides } = await slideList(zip);
  const [width, height] = sizeOf(pres).split('x').map(Number);
  await cleanSlideParts(zip, slides, width, height, (shape) => {
    const properties = elements(shape).map((node) => own(node, NS_P, 'cNvPr')).find(Boolean);
    return /^draft_/u.test(properties?.getAttribute('name') || '');
  });
};

// Убрать из пакета всё, до чего нельзя дойти по связям от _rels/.rels.
const pruneOrphans = async (zip, types) => {
  const keep = new Set([TYPES]);
  const queue = [''];
  while (queue.length) {
    const part = queue.pop();
    const relsPath = relsPathOf(part);
    const file = zip.file(relsPath);
    if (!file) continue;
    keep.add(relsPath);
    // eslint-disable-next-line no-await-in-loop
    relationships(parse(await file.async('string'))).forEach((rel) => {
      if (rel.getAttribute('TargetMode') === 'External') return;
      const target = resolve(dirOf(part), rel.getAttribute('Target') || '');
      if (keep.has(target)) return;
      keep.add(target);
      queue.push(target);
    });
  }
  let removed = 0;
  Object.keys(zip.files).forEach((name) => {
    if (zip.files[name].dir || keep.has(name)) return;
    zip.remove(name);
    removed += 1;
  });
  types.overrides.forEach((node, partName) => {
    if (zip.file(node.getAttribute('PartName').slice(1))) return;
    node.parentNode.removeChild(node);
    types.overrides.delete(partName);
  });
  return removed;
};

// Слияние по одному файлу: основа держится в памяти, файл каждой следующей
// страны можно отпустить сразу после append.
//   first – Blob / ArrayBuffer / Uint8Array / JSZip первой страны
//   sectionName – раздел PowerPoint для слайдов основы (название страны)
//   prune – убрать недостижимые части в finish (по умолчанию да)
//   offSlide – снять фигуры целиком за краем слайда (dropOffSlide)
export const createMerger = async (first, { sectionName = '', prune = true, offSlide = false } = {}) => {
  const zip = await toZip(first);
  const types = typeIndex(parse(await zip.file(TYPES).async('string')));
  const { pres, rels: presRels, slides: baseSlides } = await slideList(zip);
  const baseSize = sizeOf(pres);
  const [slideWidth, slideHeight] = baseSize.split('x').map(Number);
  // Слайды основы: связи снятых фигур уходят, их части уберёт prune.
  if (offSlide) await cleanSlideParts(zip, baseSlides, slideWidth, slideHeight);
  const sldIdLst = own(pres.documentElement, NS_P, 'sldIdLst');
  if (!sldIdLst) throw new Error('в основе нет списка слайдов');

  const taken = new Set(Object.keys(zip.files).map((name) => name.toLowerCase()));
  const counters = new Map();
  let maxSlideId = Math.max(255, ...baseSlides.map((slide) => slide.id));
  let maxPresRel = Math.max(0, ...relationships(presRels)
    .map((rel) => Number((rel.getAttribute('Id') || '').replace(/^\D+/, '')) || 0));
  const creationIds = new Set();
  const sections = [{ name: sectionName, ids: baseSlides.map((slide) => slide.id) }];
  // номер слайда → его часть (для ссылок оглавления)
  const slideParts = new Map(baseSlides.map((slide) => [slide.id, slide.path]));
  const stats = { slides: baseSlides.length, parts: 0, mediaShared: 0, mediaSavedBytes: 0 };

  // картинки основы и уже перенесённые: ключ → пути
  let media = null;
  const mediaIndex = async () => {
    if (media) return media;
    media = new Map();
    for (const name of Object.keys(zip.files)) {
      if (zip.files[name].dir || dirOf(name) !== 'ppt/media') continue;
      // eslint-disable-next-line no-await-in-loop
      const key = hashBytes(await zip.file(name).async('uint8array'));
      media.set(key, [...(media.get(key) || []), name]);
    }
    return media;
  };
  const findMedia = async (bytes) => {
    const key = hashBytes(bytes);
    for (const path of (await mediaIndex()).get(key) || []) {
      // eslint-disable-next-line no-await-in-loop
      if (zip.file(path) && sameBytes(bytes, await zip.file(path).async('uint8array'))) return path;
    }
    return null;
  };
  const rememberMedia = (bytes, path) => {
    // индекса ещё нет – соберётся из пакета вместе с этой картинкой
    if (!media) return;
    const key = hashBytes(bytes);
    media.set(key, [...(media.get(key) || []), path]);
  };

  const allocName = (srcPath) => {
    const dir = dirOf(srcPath);
    const file = fileOf(srcPath);
    const dot = file.lastIndexOf('.');
    const ext = dot > 0 ? file.slice(dot) : '';
    const stem = dot > 0 ? file.slice(0, dot) : file;
    const prefix = prefixOf(dir, stem, ext.slice(1).toLowerCase());
    const key = `${dir}/${prefix}|${ext.toLowerCase()}`;
    let number = counters.get(key);
    if (number === undefined) {
      // наибольший номер с тем же корнем в пакете основы
      const head = escapeRegExp(`${dir}/${prefix}`.toLowerCase());
      const pattern = new RegExp(`^${head}(\\d+)${escapeRegExp(ext.toLowerCase())}$`);
      number = 0;
      taken.forEach((name) => {
        const match = pattern.exec(name);
        if (match) number = Math.max(number, Number(match[1]));
      });
    }
    let path;
    do {
      number += 1;
      path = `${dir}/${prefix}${number}${ext}`;
    } while (taken.has(path.toLowerCase()));
    counters.set(key, number);
    taken.add(path.toLowerCase());
    return path;
  };

  const addOverride = (dstPath, contentType) => {
    const node = types.doc.createElementNS(NS_CT, 'Override');
    node.setAttribute('PartName', `/${dstPath}`);
    node.setAttribute('ContentType', contentType);
    types.doc.documentElement.appendChild(node);
    types.overrides.set(`/${dstPath}`.toLowerCase(), node);
  };
  const ensureType = (srcTypes, srcPath, dstPath) => {
    const override = srcTypes.overrides.get(`/${srcPath}`.toLowerCase());
    if (override) {
      addOverride(dstPath, override.getAttribute('ContentType'));
      return;
    }
    const ext = extOf(srcPath);
    const theirs = srcTypes.defaults.get(ext);
    if (!theirs) throw new Error(`у части ${srcPath} нет типа содержимого`);
    const mine = types.defaults.get(ext);
    if (!mine) {
      const node = types.doc.createElementNS(NS_CT, 'Default');
      node.setAttribute('Extension', theirs.getAttribute('Extension'));
      node.setAttribute('ContentType', theirs.getAttribute('ContentType'));
      // Default – перед Override, как пишет PowerPoint
      const firstOverride = elements(types.doc.documentElement)
        .find((item) => item.localName === 'Override');
      types.doc.documentElement.insertBefore(node, firstOverride || null);
      types.defaults.set(ext, node);
    } else if (mine.getAttribute('ContentType') !== theirs.getAttribute('ContentType')) {
      addOverride(dstPath, theirs.getAttribute('ContentType'));
    }
  };

  // p14:creationId – «паспорт» слайда для PowerPoint; у листа 2 он одинаков
  // у всех стран (один слайд шаблона) – копии получают свой
  const freshCreationId = (xml) => xml.replace(
    /(<(?:\w+:)?creationId\b[^>]*?\bval=")(\d+)(")/,
    (match, head, value, tail) => {
      let id = randomUint();
      while (creationIds.has(id)) id = randomUint();
      creationIds.add(id);
      return `${head}${id}${tail}`;
    },
  );

  const append = async (input, { sectionName: name = '' } = {}) => {
    const src = await toZip(input);
    const srcTypes = typeIndex(parse(await src.file(TYPES).async('string')));
    const { pres: srcPres, slides } = await slideList(src);
    if (sizeOf(srcPres) !== baseSize) {
      throw new Error(`размер слайда ${sizeOf(srcPres)} не совпадает с основой ${baseSize}`);
    }

    const copied = new Map(); // часть файла → часть основы
    const written = new Set();
    const shared = new Map();
    const slidePaths = new Set(slides.map((slide) => slide.path));
    slides.forEach((slide) => copied.set(slide.path, allocName(slide.path)));

    // Общая часть шаблона (макет → мастер → тема) должна совпасть с основой
    // байт в байт вместе со своими связями; иначе макет ищется по имени.
    const sameChain = async (path, seen = new Set()) => {
      if (seen.has(path)) return true;
      seen.add(path);
      const mine = zip.file(path);
      const theirs = src.file(path);
      if (!mine || !theirs) return false;
      if ((await mine.async('string')) !== (await theirs.async('string'))) return false;
      const myRels = zip.file(relsPathOf(path));
      const theirRels = src.file(relsPathOf(path));
      if (!myRels || !theirRels) return !myRels && !theirRels;
      const relsText = await theirRels.async('string');
      if ((await myRels.async('string')) !== relsText) return false;
      for (const rel of relationships(parse(relsText))) {
        if (rel.getAttribute('TargetMode') === 'External' || !SHARED.has(kindOf(rel.getAttribute('Type')))) continue;
        // eslint-disable-next-line no-await-in-loop
        if (!(await sameChain(resolve(dirOf(path), rel.getAttribute('Target')), seen))) return false;
      }
      return true;
    };
    const layoutName = (xml) => {
      const doc = parse(xml);
      const cSld = own(doc.documentElement, NS_P, 'cSld');
      return `${doc.documentElement.getAttribute('type') || ''}|${cSld ? cSld.getAttribute('name') || '' : ''}`;
    };
    const sharedTarget = async (path, kind) => {
      if (shared.has(path)) return shared.get(path);
      let found = (await sameChain(path)) ? path : null;
      if (!found && kind === 'slideLayout' && src.file(path)) {
        const wanted = layoutName(await src.file(path).async('string'));
        for (const name of Object.keys(zip.files)) {
          if (!/^ppt\/slideLayouts\/[^/]+\.xml$/.test(name)) continue;
          // eslint-disable-next-line no-await-in-loop
          if (layoutName(await zip.file(name).async('string')) === wanted) {
            found = name;
            break;
          }
        }
      }
      if (!found) throw new Error(`${kind} ${path} не совпадает с основой – файлы из разных шаблонов`);
      shared.set(path, found);
      return found;
    };

    const copyPart = async (srcPath) => {
      if (written.has(srcPath)) return copied.get(srcPath);
      const file = src.file(srcPath);
      if (!file) throw new Error(`в файле нет части ${srcPath}`);
      written.add(srcPath);
      let dstPath = copied.get(srcPath);
      let bytes = null;
      if (!dstPath && dirOf(srcPath) === 'ppt/media') {
        bytes = await file.async('uint8array');
        const same = await findMedia(bytes);
        if (same) {
          copied.set(srcPath, same);
          stats.mediaShared += 1;
          stats.mediaSavedBytes += bytes.length;
          return same;
        }
      }
      if (!dstPath) {
        dstPath = allocName(srcPath);
        copied.set(srcPath, dstPath);
      }
      ensureType(srcTypes, srcPath, dstPath);
      let refs = null;
      if (slidePaths.has(srcPath)) {
        let xml = await file.async('string');
        if (offSlide) {
          const doc = parse(xml);
          refs = dropOffSlide(doc, slideWidth, slideHeight);
          xml = serialize(doc);
        }
        zip.file(dstPath, freshCreationId(xml));
      } else {
        if (!bytes) bytes = await file.async('uint8array');
        zip.file(dstPath, bytes);
        if (dirOf(srcPath) === 'ppt/media') rememberMedia(bytes, dstPath);
      }
      stats.parts += 1;

      const relsFile = src.file(relsPathOf(srcPath));
      if (relsFile) {
        const rels = parse(await relsFile.async('string'));
        if (refs) dropUnusedRels(rels, refs);
        for (const rel of relationships(rels)) {
          if (rel.getAttribute('TargetMode') === 'External') continue;
          const kind = kindOf(rel.getAttribute('Type'));
          const target = resolve(dirOf(srcPath), rel.getAttribute('Target') || '');
          if (DROPPED.has(kind)) {
            rel.parentNode.removeChild(rel);
            continue;
          }
          if (UNSUPPORTED.has(kind)) throw new Error(`${srcPath}: связь ${kind} не переносится`);
          let moved;
          if (SHARED.has(kind)) {
            // eslint-disable-next-line no-await-in-loop
            moved = await sharedTarget(target, kind);
          } else if (rel.getAttribute('Type') === REL_SLIDE) {
            // переход на слайд внутри файла страны
            moved = copied.get(target);
            if (!moved) throw new Error(`${srcPath}: ссылка на слайд вне выгрузки ${target}`);
          } else {
            // eslint-disable-next-line no-await-in-loop
            moved = await copyPart(target);
          }
          rel.setAttribute('Target', relative(dirOf(dstPath), moved));
        }
        zip.file(relsPathOf(dstPath), serialize(rels));
      }
      return dstPath;
    };

    // сначала все части, потом запись в презентацию: сбой на середине
    // оставит только недостижимые части – их уберёт prune
    for (const slide of slides) {
      // eslint-disable-next-line no-await-in-loop
      await copyPart(slide.path);
    }
    const ids = [];
    slides.forEach((slide) => {
      maxPresRel += 1;
      const rId = `rId${maxPresRel}`;
      const rel = presRels.createElementNS(NS_REL, 'Relationship');
      rel.setAttribute('Id', rId);
      rel.setAttribute('Type', REL_SLIDE);
      rel.setAttribute('Target', relative('ppt', copied.get(slide.path)));
      presRels.documentElement.appendChild(rel);

      maxSlideId += 1;
      if (maxSlideId >= 2147483648) throw new Error('кончились номера слайдов');
      const node = pres.createElementNS(NS_P, 'p:sldId');
      node.setAttribute('id', String(maxSlideId));
      node.setAttributeNS(NS_R, 'r:id', rId);
      sldIdLst.appendChild(node);
      ids.push(maxSlideId);
      slideParts.set(maxSlideId, copied.get(slide.path));
    });
    sections.push({ name, ids });
    stats.slides += slides.length;
    return ids.length;
  };

  // Разделы PowerPoint – по стране. Слайд без раздела при наличии разделов
  // PowerPoint считает ошибкой, поэтому раздел есть у каждого.
  const writeSections = () => {
    const root = pres.documentElement;
    let extLst = own(root, NS_P, 'extLst');
    if (!extLst) {
      extLst = pres.createElementNS(NS_P, 'p:extLst');
      root.appendChild(extLst);
    }
    elements(extLst)
      .filter((ext) => ext.getAttribute('uri') === SECTION_URI)
      .forEach((ext) => extLst.removeChild(ext));
    const ext = pres.createElementNS(NS_P, 'p:ext');
    ext.setAttribute('uri', SECTION_URI);
    const list = pres.createElementNS(NS_P14, 'p14:sectionLst');
    list.setAttributeNS(NS_XMLNS, 'xmlns:p14', NS_P14);
    sections.forEach(({ name, ids }, index) => {
      if (!ids.length) return;
      const section = pres.createElementNS(NS_P14, 'p14:section');
      section.setAttribute('name', name || String(index + 1));
      section.setAttribute('id', guid());
      const slides = pres.createElementNS(NS_P14, 'p14:sldIdLst');
      ids.forEach((id) => {
        const node = pres.createElementNS(NS_P14, 'p14:sldId');
        node.setAttribute('id', String(id));
        slides.appendChild(node);
      });
      section.appendChild(slides);
      list.appendChild(section);
    });
    ext.appendChild(list);
    // PowerPoint пишет разделы первым расширением, до направляющих (p15)
    extLst.insertBefore(ext, extLst.firstChild);
  };

  // Оглавление – первым слайдом: страны (разделы) столбцами, название –
  // ссылка на первый слайд страны, справа – его номер (на печати тоже
  // пригодится). Слайд стоит на макете первого слайда основы, ссылки –
  // чёрные, как в шаблоне (решение автора, 2026-10-23). toc = { title, lang }.
  const writeToc = async ({ title, lang = 'ru-RU' }) => {
    const entries = sections.filter((section) => section.ids.length);
    if (!entries.length) return;
    const [width, height] = [slideWidth, slideHeight];
    const first = slideParts.get(entries[0].ids[0]);
    const firstRels = zip.file(relsPathOf(first));
    const layoutRel = firstRels && relationships(parse(await firstRels.async('string')))
      .find((rel) => rel.getAttribute('Type') === REL_LAYOUT);
    if (!layoutRel) throw new Error('у первого слайда нет макета');
    const layout = resolve(dirOf(first), layoutRel.getAttribute('Target'));
    const path = allocName('ppt/slides/slide.xml');

    // раскладка: поля, заголовок, столбцы (книжный лист – два, альбомный – три)
    const margin = Math.round(Math.min(width, height) * 0.07);
    const columns = width < height ? 2 : 3;
    const rows = Math.ceil(entries.length / columns);
    const titleSize = width < height ? 28 : 24;
    const titleHeight = Math.round(titleSize * 1.6 * EMU_PER_PT);
    const top = margin + titleHeight + Math.round(margin / 2);
    const row = Math.floor((height - margin - top) / rows);
    const size = Math.max(8, Math.min(16, Math.floor((row / EMU_PER_PT) / 1.6)));
    const gap = Math.round(margin / 2);
    const columnWidth = Math.floor((width - margin * 2 - gap * (columns - 1)) / columns);
    const escape = (text) => String(text).replace(/[&<>"]/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
    }[char]));
    const position = new Map(elements(sldIdLst).map((node, index) => [Number(node.getAttribute('id')), index + 2]));
    const rels = [`<Relationship Id="rId1" Type="${REL_LAYOUT}" Target="${relative(dirOf(path), layout)}"/>`];
    const run = `lang="${lang}" dirty="0"`;
    const font = '<a:latin typeface="Arial"/><a:cs typeface="Arial"/>';
    const box = (id, name, [x, y, w, h], body) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/>`
      + '<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'
      + `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`
      + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
      + `<p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${body}</p:txBody></p:sp>`;
    const shapes = [box(2, 'toc_title', [margin, margin, width - margin * 2, titleHeight],
      `<a:p><a:r><a:rPr ${run} sz="${titleSize * 100}" b="1">${font}</a:rPr><a:t>${escape(title)}</a:t></a:r></a:p>`)];
    for (let column = 0; column < columns; column += 1) {
      const part = entries.slice(column * rows, (column + 1) * rows);
      if (!part.length) break;
      const paragraphs = part.map((entry) => {
        const rId = `rId${rels.length + 1}`;
        const target = slideParts.get(entry.ids[0]);
        rels.push(`<Relationship Id="${rId}" Type="${REL_SLIDE}" Target="${relative(dirOf(path), target)}"/>`);
        return `<a:p><a:pPr><a:lnSpc><a:spcPts val="${Math.round((row / EMU_PER_PT) * 100)}"/></a:lnSpc>`
          + `<a:tabLst><a:tab pos="${columnWidth}" algn="r"/></a:tabLst></a:pPr>`
          + `<a:r><a:rPr ${run} sz="${size * 100}"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>${font}`
          + `<a:hlinkClick r:id="${rId}" action="ppaction://hlinksldjump">${TEXT_COLOR_LINK}</a:hlinkClick></a:rPr>`
          + `<a:t>${escape(entry.name)}</a:t></a:r>`
          + `<a:r><a:rPr ${run} sz="${size * 100}"><a:solidFill><a:srgbClr val="7F7F7F"/></a:solidFill>${font}</a:rPr>`
          + `<a:t>\t${position.get(entry.ids[0])}</a:t></a:r></a:p>`;
      }).join('');
      const x = margin + column * (columnWidth + gap);
      shapes.push(box(3 + column, `toc_column_${column + 1}`, [x, top, columnWidth, row * part.length], paragraphs));
    }
    const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + `<p:sld xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">`
      + `<p:cSld name="${escape(title)}"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>`
      + '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>'
      + `${shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    zip.file(path, xml);
    zip.file(relsPathOf(path), '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
      + `<Relationships xmlns="${NS_REL}">${rels.join('')}</Relationships>`);
    addOverride(path, SLIDE_TYPE);

    // в презентацию – первым
    maxPresRel += 1;
    const rId = `rId${maxPresRel}`;
    const rel = presRels.createElementNS(NS_REL, 'Relationship');
    rel.setAttribute('Id', rId);
    rel.setAttribute('Type', REL_SLIDE);
    rel.setAttribute('Target', relative('ppt', path));
    presRels.documentElement.appendChild(rel);
    maxSlideId += 1;
    const node = pres.createElementNS(NS_P, 'p:sldId');
    node.setAttribute('id', String(maxSlideId));
    node.setAttributeNS(NS_R, 'r:id', rId);
    sldIdLst.insertBefore(node, sldIdLst.firstChild);
    sections.unshift({ name: title, ids: [maxSlideId] });
    stats.slides += 1;
    return { path, id: maxSlideId };
  };

  // Ссылка «назад к содержанию» в шапке каждого слайда стран: надпись,
  // правым краем на доле right ширины, верхом на доле top высоты. Ссылка
  // висит на самой надписи (как у кнопки), а не на тексте – PowerPoint не
  // подчёркивает и не перекрашивает его. back = { text, color, right, top,
  // size, lang }.
  const writeBackLinks = async (toc, {
    text, color = '595959', right = 0.95, top = 0.015, size = 10, lang = 'ru-RU',
  }) => {
    const height = Math.round(size * 1.4 * EMU_PER_PT);
    const width = Math.round(slideWidth * 0.3);
    const x = Math.round(slideWidth * right) - width;
    const y = Math.round(slideHeight * top);
    for (const node of elements(sldIdLst)) {
      const id = Number(node.getAttribute('id'));
      const path = slideParts.get(id);
      if (id === toc.id || !path) continue;
      const relsPath = relsPathOf(path);
      // eslint-disable-next-line no-await-in-loop
      const rels = parse(await zip.file(relsPath).async('string'));
      const used = relationships(rels)
        .map((rel) => Number((rel.getAttribute('Id') || '').replace(/^\D+/, '')) || 0);
      const rId = `rId${Math.max(0, ...used) + 1}`;
      const rel = rels.createElementNS(NS_REL, 'Relationship');
      rel.setAttribute('Id', rId);
      rel.setAttribute('Type', REL_SLIDE);
      rel.setAttribute('Target', relative(dirOf(path), toc.path));
      rels.documentElement.appendChild(rel);
      zip.file(relsPath, serialize(rels));

      // eslint-disable-next-line no-await-in-loop
      const doc = parse(await zip.file(path).async('string'));
      const tree = doc.getElementsByTagNameNS(NS_P, 'spTree')[0];
      const shapeId = Math.max(0, ...Array.from(doc.getElementsByTagNameNS(NS_P, 'cNvPr'))
        .map((item) => Number(item.getAttribute('id')) || 0)) + 1;
      const shape = parse(`<p:sp xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}">`
        + `<p:nvSpPr><p:cNvPr id="${shapeId}" name="toc_back">`
        + `<a:hlinkClick r:id="${rId}" action="ppaction://hlinksldjump"/></p:cNvPr>`
        + '<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>'
        + `<p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${width}" cy="${height}"/></a:xfrm>`
        + '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>'
        + '<p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" rtlCol="0">'
        + '<a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr algn="r"/>'
        + `<a:r><a:rPr lang="${lang}" sz="${size * 100}" dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`
        + '<a:latin typeface="Arial"/><a:cs typeface="Arial"/></a:rPr>'
        + `<a:t>${String(text).replace(/[&<>]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[char]))}</a:t>`
        + '</a:r></a:p></p:txBody></p:sp>').documentElement;
      tree.appendChild(doc.importNode(shape, true));
      zip.file(path, serialize(doc));
    }
  };

  const finish = async ({
    sections: withSections = true, toc = null, back = null, type = 'blob',
  } = {}) => {
    if (toc) {
      const contents = await writeToc(toc);
      if (contents && back) await writeBackLinks(contents, back);
    }
    if (withSections) writeSections();
    zip.file(PRES, serialize(pres));
    zip.file(PRES_RELS, serialize(presRels));
    if (prune) stats.pruned = await pruneOrphans(zip, types);
    zip.file(TYPES, serialize(types.doc));
    // число слайдов в свойствах (остальные поля PowerPoint перепишет сам)
    const app = zip.file(APP);
    if (app) {
      const xml = await app.async('string');
      zip.file(APP, xml.replace(/<Slides>\d+<\/Slides>/, `<Slides>${elements(sldIdLst).length}</Slides>`));
    }
    const out = await zip.generateAsync({ type, mimeType: MIME, compression: 'DEFLATE' });
    return { file: out, stats };
  };

  return { append, finish, stats };
};

// Все файлы сразу: files – Blob / ArrayBuffer / Uint8Array / JSZip в
// порядке стран; sectionNames – названия разделов (страны), по одному на файл.
export const mergePptx = async (files, {
  sectionNames = null, prune = true, offSlide = false, toc = null, back = null, type = 'blob',
} = {}) => {
  if (!files.length) throw new Error('нечего сливать');
  const merger = await createMerger(files[0], {
    sectionName: sectionNames ? sectionNames[0] : '', prune, offSlide,
  });
  for (let index = 1; index < files.length; index += 1) {
    // eslint-disable-next-line no-await-in-loop
    await merger.append(files[index], { sectionName: sectionNames ? sectionNames[index] : '' });
  }
  const { file } = await merger.finish({
    sections: Boolean(sectionNames), toc, back, type,
  });
  return file;
};
