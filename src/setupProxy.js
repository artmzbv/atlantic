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

const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, 'data', 'slide', 'choice.json');
const ROUTE = '/__slide-choice';
const LIMIT = 256 * 1024;
const CODE = /^[A-Z]{3}$/;
const COMMENT = 'Выбор на слайде по странам — пишет дев-сервер (src/setupProxy.js) при каждом '
  + 'изменении на слайде. directions — код страны → суб-направления правой колонки (не больше '
  + 'трёх). charts — код страны → { суб-направление: [ключи графиков ряда из charts.json или '
  + 'slide:…] }, только правки; ряд без правки берёт графики по умолчанию.';

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    return null;
  }
};

const titlesOf = (value) => (Array.isArray(value)
  ? value.filter((item) => typeof item === 'string')
  : null);

const rowsOf = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const rows = {};
  Object.entries(value).forEach(([title, keys]) => {
    if (Array.isArray(keys)) rows[title] = keys.map((key) => (typeof key === 'string' ? key : null));
  });
  return rows;
};

const sorted = (object) => Object.fromEntries(Object.keys(object).sort()
  .map((key) => [key, object[key]]));

// Выбор одной страны вливается в файл: directions и charts — каждое, только
// если пришло. Пустые правки рядов снимают запись страны. Тот же текст
// не переписывается: дев-сервер пересобрал бы проект зря.
const save = (file, update) => {
  const current = readJson(file) || {};
  const directions = { ...(current.directions || {}) };
  const charts = { ...(current.charts || {}) };
  const titles = titlesOf(update.directions);
  if (titles) directions[update.code] = titles;
  const rows = rowsOf(update.charts);
  if (rows) {
    if (Object.keys(rows).length) charts[update.code] = rows;
    else delete charts[update.code];
  }
  const text = `${JSON.stringify({
    _comment: COMMENT,
    directions: sorted(directions),
    charts: sorted(charts),
  }, null, 1)}\n`;
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text) return false;
  const temp = `${file}.tmp`;
  fs.writeFileSync(temp, text, 'utf8');
  fs.renameSync(temp, file);
  return true;
};

const install = (app, file = FILE) => {
  app.post(ROUTE, (request, response) => {
    let body = '';
    let tooBig = false;
    request.setEncoding('utf8');
    request.on('data', (chunk) => {
      body += chunk;
      if (body.length > LIMIT && !tooBig) {
        tooBig = true;
        response.status(413).end();
      }
    });
    request.on('end', () => {
      if (tooBig) return;
      let update = null;
      try {
        update = JSON.parse(body);
      } catch (error) {
        update = null;
      }
      if (!update || !CODE.test(String(update.code))) {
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
