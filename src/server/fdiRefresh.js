const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { createInterface } = require('readline');
const { localRefreshOnly, pythonCommand } = require('./debtRefresh');

const execute = promisify(execFile);
const route = '/__fdi-refresh';
const guard = localRefreshOnly('x-fdi-refresh');
const fileName = 'ПИИ_все_страны.xlsx';
const errorMessage = error => String(error.stderr || error.message).trim().split(/\r?\n/).pop().slice(-500);

function installFdiRefresh(app, options = {}) {
  const root = options.root || path.resolve(__dirname, '../..');
  const dir = path.join(root, 'scripts', 'fdi');
  const book = options.mainBook || path.join(root, 'data.xlsx');
  const excel = path.join(dir, 'outputs', fileName);
  const control = path.join(dir, '.imf-dip-cache', 'dashboard');
  const python = options.python || pythonCommand();
  const command = (...args) => execute(python, ['-B', '-X', 'utf8', path.join(dir, 'download_fdi.py'), ...args],
    { windowsHide: true, cwd: dir, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' });
  const dictionary = fs.readFileSync(path.join(root, 'scripts/debt/debt_countries.tsv'), 'utf8').trim().split(/\r?\n/);
  const isoColumn = dictionary.shift().split('\t').indexOf('ISO-3');
  if (isoColumn < 0) throw new Error('В словаре стран отсутствует ISO-3.');
  const codes = new Set(dictionary.map(line => line.split('\t')[isoColumn]));
  let state = 'idle', message = '', current = null, cache;

  function info() {
    let pending = [];
    if (state !== 'running' && fs.existsSync(control)) {
      pending = fs.readdirSync(control).filter(name => name.endsWith('.json')).map(name => name.slice(0, -5))
        .filter(key => key === 'all' || codes.has(key));
    }
    return { state, message, pending, hasFile: fs.existsSync(excel) };
  }
  async function rows() {
    const s = await fs.promises.stat(book);
    const version = s.size + ':' + s.mtimeMs;
    if (!cache || version !== cache.version) {
      const pending = command('--read-dashboard', book).then(({stdout}) => ({ rows: JSON.parse(stdout), version }));
      cache = { version, pending };
      pending.catch(() => { if (cache?.pending === pending) cache = null; });
    }
    return cache.pending;
  }
  function start(res, code, resume) {
    if (code && !codes.has(code)) return res.status(400).json({message: 'Страны нет в словаре дашборда.'});
    if (state === 'running') return res.status(409).json(info());
    const key = code || 'all';
    if (resume && !fs.existsSync(path.join(control, key + '.json'))) {
      return res.status(409).json({message: 'Сохранённая загрузка ПИИ отсутствует.'});
    }
    fs.rmSync(path.join(control, key + '.stop'), { force: true });
    current = key;
    state = 'running';
    message = code ? 'Запрашиваю ПИИ · ' + code : 'Запрашиваю ПИИ по всем странам.';
    const task = command('--dashboard', book, ...(code ? ['--country', code] : []), ...(resume ? ['--resume'] : []));
    const log = createInterface({input: task.child.stdout});
    log.on('line', line => { if (line.startsWith('PROGRESS ')) message = line.slice(9); });
    task.then(({stdout}) => {
      const last = stdout.trim().split(/\r?\n/).pop();
      state = last.startsWith('PAUSED ') ? 'paused' : 'success';
      message = last.replace(/^PAUSED /, '');
      cache = null;
    }, error => { state = 'error'; message = 'ПИИ · ' + errorMessage(error); })
      .finally(() => { current = null; });
    return res.status(202).json(info());
  }
  app.get(route, guard, async (req, res) => {
    try { res.json({ ...await rows(), ...info() }); }
    catch (error) { res.json({ ...info(), message: message || 'Не удалось прочитать лист fdi. ' + errorMessage(error) }); }
  });
  for (const action of ['', '/resume']) {
    app.post(route + action, guard, (req, res) => start(res, null, Boolean(action)));
    app.post(route + action + '/country/:code', guard, (req, res) => start(res, req.params.code, Boolean(action)));
  }
  app.post(route + '/stop', guard, (req, res) => {
    if (state === 'running' && current) {
      fs.mkdirSync(control, {recursive: true});
      fs.writeFileSync(path.join(control, current + '.stop'), '');
      message = 'Запрошена остановка ПИИ. Завершается текущая операция.';
    }
    res.json(info());
  });
  app.get(route + '/file', guard, (req, res) => {
    if (!fs.existsSync(excel)) return res.status(404).json({message: 'Сначала обновите ПИИ по всем странам.'});
    return res.download(excel, fileName);
  });
}
module.exports = { installFdiRefresh };
