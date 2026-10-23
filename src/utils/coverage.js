// Заполненность контента по странам для дропдауна стран.
//
// Считается по визуальным блокам листа, а не по сырым элементам: пустая
// вводка или пустые «Ключевые инвестпроекты» — это дыра в целый блок,
// хотя элементов в них по одному-два. Каждый блок весит одинаково,
// внутри блока — доля заполненных элементов. Лист 3 (карточки проектов) —
// отдельный бинарный блок: есть хоть один проект — закрыт, нет — ноль
// (пока лист 3 выключен, 2026-10-23, блок не считается).
//
// Список блоков и их элементов — coverage_elements.json (собирается вместе
// с картой сшивки). Квазистатики и элементы-альтернативы (например,
// примечание «нет железных дорог», которое по определению есть только
// у части стран) в него не входят — иначе 100% недостижимы ни для кого.

import coverageElements from '../data/sheet/coverage_elements.json';
import { RESOURCE_CHART_ID, ROADS_CHART_ID, ROADS_KM_IDS } from './constants/constants';

const EMPTY_TEXT = new Set(['', '—', '-']);
const PORT_CARD_IDS = ['p2-port_1_card', 'p2-port_2_card', 'p2-port_3_card'];
const AIRPORT_CARD_IDS = ['p2-airport_1_card', 'p2-airport_2_card', 'p2-airport_3_card'];

const textValue = (value) => {
  let joined = '';
  (value || []).forEach((paragraph) => {
    if (paragraph === null || paragraph === undefined) return;
    const runs = Array.isArray(paragraph) ? paragraph : [paragraph];
    runs.forEach((run) => {
      joined += run && typeof run === 'object' ? (run.t ?? '') : String(run);
    });
  });
  return joined.trim();
};

const textFilled = (value) => !EMPTY_TEXT.has(textValue(value));

const tableFilled = (table) =>
  (table?.values || []).some((value) => String(value ?? '').trim() !== '');

// Все элементы страны с непустым содержимым.
const filledIds = (country) => {
  const hidden = new Set(country.hidden || []);
  const ids = new Set();
  Object.entries(country.text || {}).forEach(([id, value]) => {
    if (!hidden.has(id) && textFilled(value)) ids.add(id);
  });
  // диаграмма с флагом empty — нулевой тримап долга у страны без данных:
  // ключ в файле есть, а показывать нечего, и это дыра, а не заполненный
  // элемент (иначе блок «Финансы» закрыт у всех и данные его не двигают)
  Object.entries(country.charts || {}).forEach(([id, value]) => {
    if (hidden.has(id) || value === null || value === undefined) return;
    if (value.empty === true) return;
    ids.add(id);
  });
  Object.entries(country.tables || {}).forEach(([id, value]) => {
    if (!hidden.has(id) && tableFilled(value)) ids.add(id);
  });
  return ids;
};

export const fillStats = (countries) => {
  const blocks = Object.entries(coverageElements.blocks);
  const totalBlocks = blocks.length; // + 1 — бинарный блок листа 3 (выключен)

  return countries
    .map((country) => {
      const ids = filledIds(country);
      // «Нет» — заполненный ответ об отсутствии рейтинга; агентство
      // для такого ответа не требуется.
      if (ids.has('p1-sov_r')
        && textValue(country.text?.['p1-sov_r']).toLowerCase() === 'нет') {
        ids.add('p1-sov_sour');
      }
      // Одной заполненной карточки достаточно для всей секции портов.
      // Остальные карточки и подписи не снижают её заполненность.
      if (PORT_CARD_IDS.some((id) => ids.has(id))) {
        [...PORT_CARD_IDS, 'p2-ports_title', 'p2-ports_caption']
          .forEach((id) => ids.add(id));
      }
      // Одной заполненной карточки достаточно для всей секции аэропортов.
      if (AIRPORT_CARD_IDS.some((id) => ids.has(id))) {
        [...AIRPORT_CARD_IDS, 'p2-airports_title', 'p2-airports_caption']
          .forEach((id) => ids.add(id));
      }
      // Трёх категорий автодорог достаточно: секция засчитывается
      // целиком, включая незаполненные места под километраж.
      // Остальные элементы транспорта проверяются отдельно.
      if (ids.has(ROADS_CHART_ID)
        && country.charts[ROADS_CHART_ID].categories?.length > 2) {
        ROADS_KM_IDS.forEach((id) => ids.add(id));
      }
      // скрытые данными элементы стране не применимы: у страны с морем
      // не требуются коридоры landlocked-альтернативы, и наоборот
      const hidden = new Set(country.hidden || []);
      // «ДК: есть/нет» — по карточкам листа 3; не нужен (2026-10-23):
      // const hasRoadmap = Object.entries(country.tables || {}).some(([id, table]) => (
      //   /^p3-pr_\d+_table$/.test(id) && !hidden.has(id)
      //   && (String(table?.name ?? '').trim() !== '' || tableFilled(table))
      // ));
      // вклад блока — доля его заполненных элементов; попутно собираются
      // пробелы для второй строки дропдауна
      const gaps = [];
      let score = 0;
      blocks.forEach(([name, allMembers]) => {
        // Двух категорий ресурсов достаточно для полного блока:
        // незанятые места под остальные ресурсы не снижают прогресс.
        if (name === 'Ресурсы' && ids.has(RESOURCE_CHART_ID)
          && country.charts[RESOURCE_CHART_ID].categories?.length >= 2) {
          score += 1;
          return;
        }
        const members = allMembers.filter((id) => !hidden.has(id));
        if (!members.length) {
          score += 1;
          return;
        }
        const filled = members.filter((id) => ids.has(id)).length;
        score += filled / members.length;
        if (filled < members.length) gaps.push({ name, filled, total: members.length });
      });
      // лист 3 выключен (2026-10-23):
      // const projects = [...ids].some((id) => id.startsWith('p3-'));
      // if (projects) score += 1;
      // else gaps.push({ name: 'Проекты (лист 3)', filled: 0, total: 1 });
      // пустые блоки впереди частичных, внутри групп — по алфавиту
      gaps.sort((a, b) => (
        (a.filled === 0 ? 0 : 1) - (b.filled === 0 ? 0 : 1)
      ) || a.name.localeCompare(b.name, 'ru'));
      const closed = totalBlocks - gaps.length;
      const complete = gaps.length === 0;
      return {
        code: country.code,
        name: country.name,
        // hasRoadmap,
        filled: closed,
        total: totalBlocks,
        gaps,
        score,
        // 100% зарезервировано за полностью закрытыми: почти целая
        // заполненность не должна округляться до галочки
        percent: complete ? 100 : Math.min(99, Math.round((100 * score) / totalBlocks)),
        complete,
      };
    })
    .sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name, 'ru'));
};
