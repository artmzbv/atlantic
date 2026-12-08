const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const { createInterface } = require('readline');
const { localRefreshOnly, pythonCommand } = require('./debtRefresh');

const route = '/__trade-refresh';
const guard = localRefreshOnly('x-trade-refresh');
const execute = promisify(execFile);

function installTradeRefresh(app, options = {}) {
  const root = options.root || path.resolve(__dirname, '../..');
  const scripts = path.join(root, 'scripts');
  const book = options.mainBook || path.join(root, 'data.xlsx');
  const excel = path.join(scripts, 'comtrade', 'outputs', 'Торговля_дашборд.xlsx');
  const cli = path.join(scripts, 'trade_refresh.py');
  const python = options.python || pythonCommand();
  // Для построения графиков нужен интерпретатор сборки дашборда с python-pptx.
  const projectPython = path.join(os.homedir(), 'AppData', 'Local', 'Python', 'bin', 'python.exe');
  const reader = options.reader || process.env.ATLANTIC_TRADE_READER_PYTHON ||
    (fs.existsSync(projectPython) ? projectPython : python);
  const args = action => ['-B', '-X', 'utf8', cli, action, book];
  const config = { cwd: root, windowsHide: true };
  let state = 'idle', message = '', cached = null;
  const version = () => {
    const stat = fs.statSync(book);
    return stat.size + '-' + stat.mtimeMs;
  };
  const status = () => ({ state, message, version: version(), hasFile: fs.existsSync(excel) });

  app.get(route, guard, (req, res) => res.json(status()));
  app.get(route + '/rows', guard, async (req, res) => {
    try {
      const key = version();
      if (!cached || cached.key !== key) {
        cached = { key, result: execute(reader, args('read'), { ...config, maxBuffer: 64*1024*1024, timeout: 180000 })
          .then(({ stdout }) => JSON.parse(stdout)) };
      }
      res.json({ version: key, rows: await cached.result });
    } catch (error) {
      cached = null;
      res.status(500).json({ message: 'Не удалось прочитать торговлю из Sheet1. ' + String(error.stderr || error.message).trim().slice(-400) });
    }
  });
  app.get(route + '/file', guard, (req,res) => res.download(excel));
  app.post(route, guard, (req, res) => {
    const mode = req.query.mode || 'both';
    if (!['both','world','russia'].includes(mode)) return res.status(400).json({message: 'Неизвестный вид торговли.'});
    if (state !== 'running') {
      state = 'running';
      message = 'Проверяю публикации UN Comtrade.';
      const child = spawn(python, [...args('refresh'), '--mode', mode], { ...config, stdio: ['ignore','pipe','pipe'] });
      let last = '', errorText = '';
      createInterface({ input: child.stdout }).on('line', line => {
        last = line.trim();
        if (last.startsWith('PROGRESS ')) message = last.slice(9);
      });
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', chunk => { errorText = (errorText + chunk).slice(-2000); });
      child.on('error', error => { errorText = error.message; });
      child.on('close', code => {
        state = code === 0 ? 'success' : 'error';
        message = code === 0 ? last : (errorText.trim() || 'Обновление прервано.') +
          ' Нажмите ещё раз, чтобы продолжить с сохранённых результатов.';
        cached = null;
      });
    }
    return res.status(202).json(status());
  });
}

module.exports = { installTradeRefresh };
