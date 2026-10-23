// Слияние выгрузок стран в одну презентацию («Все страны – один PPTX»):
// слайды всех стран, у каждой части своё имя, тип содержимого и связи,
// которые ведут на существующие части, – иначе PowerPoint предлагает
// восстановить файл.
jest.setTimeout(60000);

import fs from 'fs';
import path from 'path';
import JSZip from 'jszip';
import { exportSheet } from './exportPptx';
import { mergePptx } from './mergePptx';

const P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main';
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const xml = (value) => new DOMParser().parseFromString(value, 'application/xml');

const blobToArrayBuffer = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsArrayBuffer(blob);
});

const country = (code) => JSON.parse(fs.readFileSync(
  path.join(process.cwd(), 'src', 'data', 'countries', `${code}.json`)
));

// часть первого слайда презентации (оглавления)
const tocPart = async (zip) => {
  const pres = xml(await zip.file('ppt/presentation.xml').async('string'));
  const rels = xml(await zip.file('ppt/_rels/presentation.xml.rels').async('string'));
  const rId = pres.getElementsByTagNameNS(P, 'sldId')[0].getAttributeNS(R, 'id');
  return Array.from(rels.getElementsByTagName('Relationship'))
    .find((rel) => rel.getAttribute('Id') === rId).getAttribute('Target').replace('slides/', '');
};

const resolve = (dir, target) => {
  const out = [];
  `${dir}/${target}`.split('/').forEach((part) => {
    if (!part || part === '.') return;
    if (part === '..') out.pop();
    else out.push(part);
  });
  return out.join('/');
};

// Фигуры слайда (не группы) с рамкой на слайде и целиком за его краем –
// с учётом переноса и масштаба групп.
const FRAMES = ['sp', 'graphicFrame', 'pic', 'cxnSp'];
const leaves = (slide, [width, height]) => {
  const inside = [];
  const outside = [];
  const pair = (xfrm, tag, a, b) => {
    const node = xfrm && Array.from(xfrm.childNodes).find((item) => item.localName === tag);
    return node ? [Number(node.getAttribute(a)), Number(node.getAttribute(b))] : null;
  };
  const xfrmOf = (node) => {
    const props = Array.from(node.childNodes).find((item) => ['grpSpPr', 'spPr'].includes(item.localName));
    const holder = node.localName === 'graphicFrame' ? node : props;
    return holder && Array.from(holder.childNodes).find((item) => item.localName === 'xfrm');
  };
  const visit = (parent, [dx, dy, sx, sy]) => {
    Array.from(parent.childNodes).filter((node) => node.nodeType === 1).forEach((item) => {
      const node = item.localName === 'AlternateContent'
        ? Array.from((item.getElementsByTagName('mc:Choice')[0] || item).childNodes)
          .find((child) => child.nodeType === 1)
        : item;
      if (!node) return;
      const xfrm = xfrmOf(node);
      const off = pair(xfrm, 'off', 'x', 'y');
      const ext = pair(xfrm, 'ext', 'cx', 'cy');
      if (!off || !ext) return;
      const x = dx + off[0] * sx;
      const y = dy + off[1] * sy;
      if (node.localName === 'grpSp') {
        const chOff = pair(xfrm, 'chOff', 'x', 'y') || off;
        const chExt = pair(xfrm, 'chExt', 'cx', 'cy') || ext;
        const gx = chExt[0] ? ext[0] / chExt[0] : 1;
        const gy = chExt[1] ? ext[1] / chExt[1] : 1;
        visit(node, [x - chOff[0] * gx * sx, y - chOff[1] * gy * sy, sx * gx, sy * gy]);
        return;
      }
      if (!FRAMES.includes(node.localName)) return;
      const name = node.getElementsByTagNameNS(P, 'cNvPr')[0]?.getAttribute('name');
      const label = `${name}@${Math.round(x / 9525)},${Math.round(y / 9525)}`;
      if (x + ext[0] * sx <= 0 || y + ext[1] * sy <= 0 || x >= width || y >= height) outside.push(label);
      else inside.push(label);
    });
  };
  visit(slide.getElementsByTagNameNS(P, 'spTree')[0], [0, 0, 1, 1]);
  return { inside, outside };
};

test('merges the sheets of several countries into one valid presentation', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'public', 'sheet', 'template.pptx'));
  global.fetch = jest.fn(async () => ({ ok: true, arrayBuffer: async () => Uint8Array.from(source) }));
  // Гамбия – со своим листом 1: другой слайд шаблона, тот же макет
  const codes = ['KEN', 'GMB', 'CPV'];
  const files = [];
  for (const code of codes) {
    // eslint-disable-next-line no-await-in-loop
    files.push(await blobToArrayBuffer(await exportSheet(country(code), '/sheet/template.pptx')));
  }
  const merged = await mergePptx(files, {
    sectionNames: codes,
    offSlide: true,
    toc: { title: 'Содержание' },
    back: { text: 'К содержанию ↑' },
    type: 'uint8array',
  });
  const zip = await JSZip.loadAsync(merged);

  // слайды всех стран, номера разные
  const pres = xml(await zip.file('ppt/presentation.xml').async('string'));
  const slideIds = Array.from(pres.getElementsByTagNameNS(P, 'sldId'));
  // оглавление и по два листа на страну
  expect(slideIds).toHaveLength(1 + codes.length * 2);
  const numbers = slideIds.map((node) => node.getAttribute('id'));
  expect(new Set(numbers).size).toBe(numbers.length);

  // раздел на страну, в каждом – её слайды
  const sections = Array.from(pres.getElementsByTagNameNS(P14, 'section'));
  expect(sections.map((node) => node.getAttribute('name'))).toEqual(['Содержание', ...codes]);
  expect(sections.flatMap((node) => Array.from(node.getElementsByTagNameNS(P14, 'sldId'))
    .map((item) => item.getAttribute('id')))).toEqual(numbers);

  // связи ведут на существующие части, у каждой части – тип содержимого
  const types = xml(await zip.file('[Content_Types].xml').async('string'));
  const overrides = new Set(Array.from(types.getElementsByTagName('Override'))
    .map((node) => node.getAttribute('PartName').slice(1).toLowerCase()));
  const defaults = new Set(Array.from(types.getElementsByTagName('Default'))
    .map((node) => node.getAttribute('Extension').toLowerCase()));
  const parts = Object.keys(zip.files).filter((name) => !zip.files[name].dir && name !== '[Content_Types].xml');
  parts.forEach((name) => {
    const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
    expect([name, overrides.has(name.toLowerCase()) || defaults.has(ext)]).toEqual([name, true]);
  });
  overrides.forEach((name) => expect(parts.map((part) => part.toLowerCase())).toContain(name));
  for (const relsName of parts.filter((name) => name.endsWith('.rels'))) {
    const owner = relsName.replace(/_rels\//, '').replace(/\.rels$/, '');
    const dir = owner.includes('/') ? owner.slice(0, owner.lastIndexOf('/')) : '';
    // eslint-disable-next-line no-await-in-loop
    const rels = xml(await zip.file(relsName).async('string'));
    const ids = [];
    Array.from(rels.getElementsByTagName('Relationship')).forEach((rel) => {
      ids.push(rel.getAttribute('Id'));
      if (rel.getAttribute('TargetMode') === 'External') return;
      const target = resolve(dir, rel.getAttribute('Target'));
      expect([relsName, target, Boolean(zip.file(target))]).toEqual([relsName, target, true]);
    });
    expect(new Set(ids).size).toBe(ids.length);
  }

  // одна часть диаграммы – одна рамка: копии не делят диаграммы
  const chartOwners = new Map();
  for (const node of slideIds) {
    const rId = node.getAttributeNS(R, 'id');
    // eslint-disable-next-line no-await-in-loop
    const presRels = xml(await zip.file('ppt/_rels/presentation.xml.rels').async('string'));
    const slidePath = resolve('ppt', Array.from(presRels.getElementsByTagName('Relationship'))
      .find((rel) => rel.getAttribute('Id') === rId).getAttribute('Target'));
    const slideRels = slidePath.replace('slides/', 'slides/_rels/') + '.rels';
    // eslint-disable-next-line no-await-in-loop
    const rels = xml(await zip.file(slideRels).async('string'));
    Array.from(rels.getElementsByTagName('Relationship'))
      .filter((rel) => /\/chart$/.test(rel.getAttribute('Type')))
      .forEach((rel) => {
        const target = resolve('ppt/slides', rel.getAttribute('Target'));
        expect(chartOwners.get(target)).toBeUndefined();
        chartOwners.set(target, slidePath);
      });
  }
  expect(chartOwners.size).toBeGreaterThan(codes.length * 10);

  // За краем листа ничего нет: запаркованные альтернативы шаблона сняты.
  // Всё, что видно на листе страны, осталось – и дети запаркованной группы,
  // которых импорт переставил на лист (график «Импорт России» у Гамбии).
  const size = pres.getElementsByTagNameNS(P, 'sldSz')[0];
  const area = [Number(size.getAttribute('cx')), Number(size.getAttribute('cy'))];
  const slidesOf = async (pack) => {
    const order = xml(await pack.file('ppt/presentation.xml').async('string'));
    const presRels = xml(await pack.file('ppt/_rels/presentation.xml.rels').async('string'));
    const targets = new Map(Array.from(presRels.getElementsByTagName('Relationship'))
      .map((rel) => [rel.getAttribute('Id'), resolve('ppt', rel.getAttribute('Target'))]));
    return Promise.all(Array.from(order.getElementsByTagNameNS(P, 'sldId'))
      .map(async (node) => xml(await pack.file(targets.get(node.getAttributeNS(R, 'id'))).async('string'))));
  };
  const [toc, ...mergedSlides] = await slidesOf(zip);

  // оглавление: название страны – ссылка на её первый слайд, рядом номер
  const tocRels = xml(await zip.file(`ppt/slides/_rels/${await tocPart(zip)}.rels`).async('string'));
  const linkTarget = new Map(Array.from(tocRels.getElementsByTagName('Relationship'))
    .map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target')]));
  const presRels = xml(await zip.file('ppt/_rels/presentation.xml.rels').async('string'));
  const slideOfRel = new Map(Array.from(presRels.getElementsByTagName('Relationship'))
    .map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target').replace('slides/', '')]));
  const order = slideIds.map((node) => slideOfRel.get(node.getAttributeNS(R, 'id')));
  const links = Array.from(toc.getElementsByTagNameNS(A, 'p'))
    .map((paragraph) => {
      const click = paragraph.getElementsByTagNameNS(A, 'hlinkClick')[0];
      if (!click) return null;
      const texts = Array.from(paragraph.getElementsByTagNameNS(A, 't')).map((node) => node.textContent);
      return {
        name: texts[0],
        target: linkTarget.get(click.getAttributeNS(R, 'id')),
        number: texts[1].trim(),
        action: click.getAttribute('action'),
      };
    })
    .filter(Boolean);
  expect(links.map((link) => link.name)).toEqual(codes);
  links.forEach((link, index) => {
    expect(link.action).toBe('ppaction://hlinksldjump');
    expect(link.target).toBe(order[1 + index * 2]);
    expect(link.number).toBe(String(2 + index * 2));
  });

  // на каждом слайде стран – ссылка на оглавление, висит на надписи
  for (const part of order.slice(1)) {
    // eslint-disable-next-line no-await-in-loop
    const slide = xml(await zip.file(`ppt/slides/${part}`).async('string'));
    // eslint-disable-next-line no-await-in-loop
    const rels = xml(await zip.file(`ppt/slides/_rels/${part}.rels`).async('string'));
    const back = Array.from(slide.getElementsByTagNameNS(P, 'cNvPr'))
      .find((node) => node.getAttribute('name') === 'toc_back');
    const click = back.getElementsByTagNameNS(A, 'hlinkClick')[0];
    expect(click.getAttribute('action')).toBe('ppaction://hlinksldjump');
    const target = Array.from(rels.getElementsByTagName('Relationship'))
      .find((rel) => rel.getAttribute('Id') === click.getAttributeNS(R, 'id')).getAttribute('Target');
    expect(target).toBe(order[0]);
    expect(back.parentNode.parentNode.textContent).toContain('К содержанию');
  }
  const ownSlides = [];
  for (const file of files) {
    // eslint-disable-next-line no-await-in-loop
    ownSlides.push(...await slidesOf(await JSZip.loadAsync(file)));
  }
  expect(mergedSlides).toHaveLength(ownSlides.length);
  let parked = 0;
  ownSlides.forEach((slide, index) => {
    const before = leaves(slide, area);
    const after = leaves(mergedSlides[index], area);
    expect(after.outside).toEqual([]);
    // ссылка «назад» – единственная новая фигура на слайде страны
    expect(after.inside.filter((label) => label.startsWith('toc_back@'))).toHaveLength(1);
    expect(after.inside.filter((label) => !label.startsWith('toc_back@'))).toEqual(before.inside);
    parked += before.outside.length;
  });
  // в выгрузках стран запаркованное было – снимать было что
  expect(parked).toBeGreaterThan(0);
});
