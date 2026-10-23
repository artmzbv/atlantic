// Легенда карты на слайде: пункты, снятые у страны на дашборде, снимаются и
// на слайде. Пункт, снятый на дашборде ради своей альтернативы (у ЮАР
// «существующие ж/д» другим значком, infra_legend_rails_exist_alt), на
// слайде остаётся: своей альтернативы там нет.
import fs from 'fs';
import path from 'path';
import slideLayout from '../data/slide/layout.json';
import { slideContent } from './slideContent';

// у jsdom нет canvas: подгонка текста слайда (slideFit.js) меряет строки
// приблизительно – для легенды это неважно
HTMLCanvasElement.prototype.getContext = () => ({
  font: '',
  measureText: (text) => ({ width: String(text).length * 5 }),
});

const country = (code) => JSON.parse(fs.readFileSync(
  path.join(process.cwd(), 'src', 'data', 'countries', `${code}.json`)
));

// фигуры пункта легенды на самом слайде (не в запаркованных блоках)
const legendItem = (item) => slideLayout.sheets[0].elements
  .filter((element) => element.box[0] < slideLayout.w && element.box[1] < slideLayout.h)
  .filter((element) => (element.groupPath || [])
    .some((group) => group === item || group.startsWith(`${item}_`)))
  .map((element) => element.id);

test('keeps the existing-railways legend item on the slide for alt countries', () => {
  const exist = legendItem('infra_legend_rails_exist');
  expect(exist.length).toBeGreaterThan(0);

  // ЮАР: на дашборде пункт заменён альтернативой – на слайде он есть
  const zaf = country('ZAF');
  expect(zaf.hidden).toEqual(expect.arrayContaining(['p2-infra_legend_rails_exist_text']));
  const zafHidden = new Set(slideContent(zaf, []).hidden);
  expect(exist.filter((id) => zafHidden.has(id))).toEqual([]);

  // Кабо-Верде (острова): ж/д нет – пункт снят и на слайде
  const cpvHidden = new Set(slideContent(country('CPV'), []).hidden);
  expect(exist.every((id) => cpvHidden.has(id))).toBe(true);
});
