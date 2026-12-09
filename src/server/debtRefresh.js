const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { createInterface } = require('readline');

const execute = promisify(execFile);
const ROUTE = '/__debt-refresh';
const FILENAME = 'Внешний_долг_все_страны.xlsx';
const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/i;

function pythonCommand() {
  if (process.env.ATLANTIC_PYTHON) return process.env.ATLANTIC_PYTHON;
  const windows = process.platform === 'win32';
  const candidates = [
    process.env.VIRTUAL_ENV && path.join(process.env.VIRTUAL_ENV, windows ? 'Scripts/python.exe' : 'bin/python'),
    process.env.CONDA_PREFIX && path.join(process.env.CONDA_PREFIX, windows ? 'python.exe' : 'bin/python'),
    path.join(os.homedir(), 'anaconda3', windows ? 'python.exe' : 'bin/python'),
  ];
  return candidates.find(candidate => candidate && fs.existsSync(candidate)) || (windows ? 'python' : 'python3');
}

const localRefreshOnly = header => function localRequest(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const remote = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const host = req.headers.host || '';
  const origin = req.headers.origin;
  const expectedOrigin = (req.socket.encrypted ? 'https://' : 'http://') + host;
  const local = remote === '::1' || remote === '127.0.0.1';
  const site = req.headers['sec-fetch-site'];
  if (!local || !LOCAL_HOST.test(host) || (origin && origin !== expectedOrigin)
    || (site && site !== 'same-origin' && site !== 'none')) {
    return res.status(403).json({ message: 'Запрос доступен только из локального дашборда.' });
  }
  if (req.method === 'POST' && req.headers[header] !== '1') {
    return res.status(403).json({ message: 'Для обновления используйте кнопку в дашборде.' });
  }
  return next();
};

const localRequest = localRefreshOnly('x-debt-refresh');

function errorText(error) {
  if (error.code === 'ENOENT') return 'Проверьте путь к Python и папке scripts/debt.';
  if (error.killed) return 'Превышено время ожидания процесса Python.';
  const lines = String(error.stderr || error.message).trim().split(/\r?\n/).filter(Boolean);
  const lastLine = (lines.pop() || 'Неизвестная ошибка.').slice(-650);
  if (/PermissionError|WinError 32|EBUSY/.test(lastLine)) return 'Нет доступа к файлу. Проверьте доступ в Excel и повторите обновление.';
  return lastLine;
}

function installDebtRefresh(app, options = {}) {
  const directory = options.directory || path.resolve(__dirname, '../../scripts/debt');
  const python = options.python || pythonCommand();
  const mainBook = options.mainBook || path.resolve(directory, '../../data.xlsx');
  const download = path.join(directory, FILENAME);
  let state = 'idle';
  let message = '';
  let summary = null;
  let dictionary = null;

  const runPython = (args, timeout) => execute(python, ['-B', '-X', 'utf8', ...args], {
    cwd: directory, shell: false, windowsHide: true, encoding: 'utf8', timeout,
    maxBuffer: 4 * 1024 * 1024,
  });

  async function countryScope() {
    const stat = await fs.promises.stat(path.join(directory, 'debt_countries.tsv'));
    const key = stat.mtimeMs + ':' + stat.size;
    if (!dictionary || dictionary.key !== key) {
      dictionary = { key, result: runPython(['download_debt.py', 'scope'], 60000).then(({stdout}) => JSON.parse(stdout)) };
    }
    return dictionary.result;
  }

  async function readRows(scope) {
    const { stdout } = await runPython(['download_debt.py', 'read', mainBook], 60000);
    const rows = JSON.parse(stdout);
    const codes = new Set(Array.isArray(rows) ? rows.map(row => row.code) : []);
    if (!Array.isArray(rows) || rows.length !== scope.length || scope.some(row => !codes.has(row.code))) {
      throw new Error('В итоговой книге нужны все страны из словаря. Обновите данные кнопкой.');
    }
    return rows;
  }

  async function info(scope) {
    let stat;
    const hasFile = await fs.promises.stat(download).then(s => s.isFile(), error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });
    try {
      stat = await fs.promises.stat(mainBook);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      summary = null;
      return { hasFile, updatedAt: null, rows: [], error: 'Не найдена основная книга data.xlsx.' };
    }
    const key = stat.mtimeMs + ':' + stat.size + ':' + dictionary.key;
    if (!summary || summary.key !== key) {
      summary = { key, result: readRows(scope).then(rows => ({ rows }), error => ({ rows: [], error: errorText(error) })) };
    }
    const data = await summary.result;
    if (data.error && !data.error.includes('Обновите данные кнопкой') && summary?.key === key) summary = null;
    return { hasFile, updatedAt: stat.mtime.toISOString(), ...data };
  }

  async function snapshot() {
    try {
      const scope = await countryScope();
      const { error, ...file } = await info(scope);
      if (error && state !== 'running' && state !== 'error') {
        if (state === 'idle' && error.includes('Обновите данные кнопкой')) {
          return { ...file, scope, state, message: `В словаре ${scope.length} стран и территорий. Выберите «Внешний долг» в меню «Все страны» и нажмите «Обновить».` };
        }
        return { ...file, scope, state: 'error', message: 'Не удалось прочитать Excel. ' + error };
      }
      return { ...file, scope, state, message };
    } catch (error) {
      return { hasFile: false, updatedAt: null, rows: [], state: 'error', message: errorText(error) };
    }
  }

  async function update(country = null) {
    state = 'running';
    message = country ? 'Обновляется внешний долг · ' + country : 'Загружаются данные по всем странам из словаря.';
    try {
      const task = runPython(['download_debt.py', 'refresh', mainBook, ...(country ? ['--country', country] : [])], 90 * 60 * 1000);
      const log = createInterface({ input: task.child.stdout });
      log.on('line', line => {
        if (line.startsWith('PROGRESS ')) message = line.slice(9, 250);
      });
      const { stdout } = await task;
      summary = null;
      const file = await info(await countryScope());
      if (file.error) throw new Error(file.error);
      state = 'success';
      message = stdout.trim().split(/\r?\n/).pop() || 'Данные стран из словаря обновлены из листа debt.';
    } catch (error) {
      state = 'error';
      message = 'Не удалось обновить внешний долг. ' + errorText(error);
    }
  }

  app.get(ROUTE, localRequest, async (req, res) => res.json(await snapshot()));
  app.post(ROUTE + '/country/:code', localRequest, async (req, res) => {
    try {
      const code = req.params.code;
      if (!(await countryScope()).some(entry => entry.code === code)) {
        return res.status(400).json({message: 'Страна отсутствует в словаре дашборда.'});
      }
      if (state === 'running') return res.status(409).json(await snapshot());
      void update(code);
      return res.status(202).json(await snapshot());
    } catch (error) {
      return res.status(500).json({message: errorText(error)});
    }
  });
  app.post(ROUTE, localRequest, async (req, res) => {
    if (state !== 'running') void update();
    res.status(202).json(await snapshot());
  });
  app.get(ROUTE + '/file', localRequest, (req, res) => {
    res.download(download, FILENAME, error => {
      if (!error || res.headersSent) return;
      const missing = error.code === 'ENOENT' || error.status === 404;
      res.status(missing ? 404 : 500).json({
        message: missing ? 'Файл ещё не создан. Нажмите «Обновить».' : 'Не удалось прочитать файл Excel.',
      });
    });
  });
}

module.exports = { installDebtRefresh, localRefreshOnly, pythonCommand };
