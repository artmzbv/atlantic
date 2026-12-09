// Дев-сервер (npm start): выбор на слайде записывается в файл проекта.
//
// Направления правой колонки и правки рядов графиков по странам браузер
// хранит у себя (src/utils/slideChoice.js), а при каждом изменении
// отправляет выбор страны сюда — он ложится в src/data/slide/choice.json.
// Так выбор не пропадает при очистке браузера, одинаков в любом браузере
// и уезжает вместе с проектом. У собранной версии (npm run build) сервера
// нет: там выбор живёт только в браузере.
//
// create-react-app подхватывает этот файл сам при запуске дев-сервера;
// после правок здесь дев-сервер нужно перезапустить.

/* global Atomics, SharedArrayBuffer */
const fs = require('fs');
const path = require('path');
const { installPdf } = require('./server/exportPdf');
const { installDebtRefresh } = require('./server/debtRefresh');
const { installTradeRefresh } = require('./server/tradeRefresh');
const { installFdiRefresh } = require('./server/fdiRefresh');

const FILE = path.join(__dirname, 'data', 'slide', 'choice.json');
const ROUTE = '/__slide-choice';
const LIMIT = 256 * 1024;            // байт
const CODE = /^[A-Z]{3}$/;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const COMMENT = 'Выбор на слайде по странам — пишет дев-сервер (src/setupProxy.js) при каждом '
  + 'изменении на слайде. directions — код страны → суб-направления правой колонки (не больше '
  + 'трёх). charts — код страны → { суб-направление: [ключи графиков ряда из charts.json или '
  + 'slide:…] }, только правки; ряд без правки берёт графики по умолчанию. map — код страны → '
  + 'левая колонка: [ключ графика или null, …] — места по уровням рядов выбраны вручную, '
  + 'false — карта; нет записи — графики, подобранные под направления.';

const readText = (file) => {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    return null;
  }
};

// Windows не даёт заменить файл, пока его читает кто-то ещё (пересборка
// проекта, антивирус, индексатор): замена повторяется с паузой, а если
// так и не вышло — файл переписывается на месте.
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const replace = (temp, file, text) => {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      fs.renameSync(temp, file);
      return;
    } catch (error) {
      if (!BUSY.has(error.code)) throw error;
      pause(25 * (attempt + 1));
    }
  }
  try {
    fs.writeFileSync(file, text, 'utf8');
  } finally {
    fs.rmSync(temp, { force: true });
  }
};

// Файл пишется в том же виде, что был: отступ, переводы строк, перевод
// строки в конце — иначе первая же запись перекраивала бы весь файл.
// Тот же текст не переписывается: дев-сервер пересобрал бы проект зря.
const writeJson = (file, old, data) => {
  const style = old === null ? { indent: 1, eol: '\n', final: true } : {
    indent: (old.match(/\n([ \t]+)"/) || [null, ' '])[1],
    eol: old.includes('\r\n') ? '\r\n' : '\n',
    final: /\n$/.test(old),
  };
  const body = JSON.stringify(data, null, style.indent).replace(/\n/g, style.eol);
  const text = style.final ? `${body}${style.eol}` : body;
  if (old === text) return false;
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, text, 'utf8');
  try {
    replace(temp, file, text);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
  return true;
};

const titlesOf = (value) => (Array.isArray(value)
  ? value.filter((item) => typeof item === 'string')
  : null);

const rowsOf = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value)
    .filter(([title, keys]) => !BAD_KEYS.has(title) && Array.isArray(keys))
    .map(([title, keys]) => [title, keys.map((key) => (typeof key === 'string' ? key : null))]));
};

// места графиков вместо карты: по одному на ряд, ключ или null
const MAP_SLOTS = 3;
const slotsOf = (value) => (Array.isArray(value)
  ? Array.from({ length: MAP_SLOTS }, (_, index) => (
    typeof value[index] === 'string' && value[index] ? value[index] : null))
  : null);

const sorted = (object) => Object.fromEntries(Object.keys(object).sort()
  .map((key) => [key, object[key]]));

// Выбор одной страны вливается в файл: directions, charts и map — каждое, только
// если пришло. Пустые правки рядов снимают запись страны. Файл, который не
// читается (конфликт слияния в git, опечатка при правке руками), не
// трогается: иначе в нём осталась бы одна эта страна.
const save = (file, update) => {
  const old = readText(file);
  let current = {};
  // пустой файл и метка BOM от «Блокнота» — не повод отказать в записи
  const body = old === null ? '' : old.replace(/^\uFEFF/, '').trim();
  if (body) {
    try {
      current = JSON.parse(body);
    } catch (error) {
      throw new Error(`${path.basename(file)} не читается как JSON — исправьте файл, выбор не записан`);
    }
  }
  const directions = { ...(current.directions || {}) };
  const charts = { ...(current.charts || {}) };
  const titles = titlesOf(update.directions);
  if (titles) directions[update.code] = titles;
  // null — страну вернули к предвыбору: её выбор из файла убирается
  if (update.directions === null) delete directions[update.code];
  const rows = rowsOf(update.charts);
  if (rows) {
    if (Object.keys(rows).length) charts[update.code] = rows;
    else delete charts[update.code];
  }
  // левая колонка: места или false (карта) — запись страны; null — по
  // умолчанию (графики под направления), запись снимается
  const map = { ...(current.map || {}) };
  const slots = slotsOf(update.map);
  if (slots) map[update.code] = slots;
  if (update.map === false) map[update.code] = false;
  if (update.map === null) delete map[update.code];
  // метка сброса выбора в браузере (slideChoice.js) переживает запись
  return writeJson(file, old, {
    _comment: COMMENT,
    ...(typeof current.reset === 'string' ? { reset: current.reset } : {}),
    directions: sorted(directions),
    charts: sorted(charts),
    ...(Object.keys(map).length ? { map: sorted(map) } : {}),
  });
};

// Писать может только сама страница дашборда: запрос с чужого сайта
// (другой порт или адрес) отклоняется, и тело — только JSON.
const ownPage = (request) => {
  const origin = request.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== request.headers.host) return false;
    } catch (error) {
      return false;
    }
  }
  const site = request.headers['sec-fetch-site'];
  if (site && site !== 'same-origin') return false;
  return /^application\/json\b/i.test(request.headers['content-type'] || '');
};

const install = (app, file = FILE) => {
  installPdf(app);
  installDebtRefresh(app);
  installTradeRefresh(app);
  installFdiRefresh(app);
  app.post(ROUTE, (request, response) => {
    if (!ownPage(request)) {
      response.status(403).end();
      request.resume();
      return;
    }
    const chunks = [];
    let size = 0;
    let tooBig = false;
    request.on('data', (chunk) => {
      if (tooBig) return;
      size += chunk.length;
      if (size > LIMIT) {
        tooBig = true;
        chunks.length = 0;
        response.status(413).end();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (tooBig) return;
      let update = null;
      try {
        update = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch (error) {
        update = null;
      }
      if (!update || typeof update.code !== 'string' || !CODE.test(update.code)) {
        response.status(400).end();
        return;
      }
      try {
        save(file, update);
        response.status(204).end();
      } catch (error) {
        response.status(500).end(String(error.message));
      }
    });
  });
};

module.exports = install;
module.exports.save = save;
module.exports.ROUTE = ROUTE;
