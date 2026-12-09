const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { promisify } = require('util');
const { randomUUID } = require('crypto');
const { localRefreshOnly, pythonCommand } = require('./debtRefresh');

const route = '/__trade-refresh';
const guard = localRefreshOnly('x-trade-refresh');
const execute = promisify(execFile);
const active = new Set(['running', 'waiting', 'stopping', 'finishing']);
function readJSON(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function writeJSON(file, value) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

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
  let cached = null;
  const control = path.join(scripts,'comtrade','.comtrade-cache','dashboard','control');
  const pointer = path.join(control,'job.json');
  const stateFile = id => path.join(control,id + '.json');
  const stopFile = id => path.join(control,id + '.stop');
  function current() {
    const job = readJSON(pointer);
    if (!job) return {state:'idle', message:''};
    const info = readJSON(stateFile(job.id)) || {state:'running',message:'Запускаю загрузку.',resumeAt:job.resumeAt};
    const stopped = fs.existsSync(stopFile(job.id));
    if (active.has(info.state)) {
      if (!alive(job.pid)) {
        return {...job,...info,state:'paused', recover:info.state === 'waiting' && !stopped,
          message:'Загрузка прервана. Можно продолжить с сохранённого места.'};
      }
      if (stopped && info.state !== 'finishing') return {...job,...info,state:'stopping',message:'Останавливаю загрузку. Завершаю текущий запрос.'};
    }
    return {...job,...info};
  }
  // Сериализуем команды из нескольких окон и обоих локальных серверов.
  function command(fn) {
    fs.mkdirSync(control,{recursive:true});
    const lock = path.join(control,'command.lock');
    let fd;
    try { fd = fs.openSync(lock,'wx'); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() - fs.statSync(lock).mtimeMs < 30000) return;
      fs.unlinkSync(lock);
      fd = fs.openSync(lock,'wx');
    }
    try { fn(current()); } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
  }
  function start(mode, year, resumeAt, previous, country) {
    const id = randomUUID();
    const file = stateFile(id);
    const child = spawn(python, [...args('refresh'),'--mode',mode,'--year',String(year),'--control',file,
      '--resume-at',String(resumeAt || 0), ...(country ? ['--country',country] : [])], {...config,detached:true,stdio:'ignore'});
    child.once('error', e => writeJSON(file,{state:'error',message:'Не удалось запустить загрузчик: '+e.message}));
    child.once('exit', () => {
      cached = null;
      if (current().recover) recover();
    });
    child.unref();
    writeJSON(pointer,{id,mode,year,country:country || null,resumeAt:resumeAt || 0,pid:child.pid});
    if (previous.id) {
      fs.rmSync(stopFile(previous.id),{force:true});
      fs.rmSync(stateFile(previous.id),{force:true});
    }
  }
  function recover() {
    if (current().recover) command(job => {
      if (job.recover) start(job.mode,job.year,job.resumeAt,job,job.country);
    });
  }
  recover();
  const version = () => {
    const stat = fs.statSync(book);
    return stat.size + '-' + stat.mtimeMs;
  };
  const status = () => {
    const {state,message,mode,country,resumeAt} = current();
    return {state,message,mode,country:country || null,resumeAt:resumeAt || null,version:version(),hasFile:fs.existsSync(excel)};
  };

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
      res.status(500).json({ message: 'Не удалось прочитать торговлю из tr_ru. ' + String(error.stderr || error.message).trim().slice(-400) });
    }
  });
  app.get(route + '/file', guard, (req,res) => res.download(excel));
  app.post(route, guard, (req, res) => {
    const mode = req.query.mode || 'both';
    if (!['both','world','russia'].includes(mode)) return res.status(400).json({message: 'Неизвестный вид торговли.'});
    const country = req.query.country ?? null;
    if (country !== null) {
      const dictionary = fs.readFileSync(path.join(scripts,'debt','debt_countries.tsv'),'utf8').trim().split(/\r?\n/);
      const iso = dictionary[0].split('\t').indexOf('ISO-3');
      if (typeof country !== 'string' || !/^[A-Z]{3}$/.test(country) ||
          !dictionary.slice(1).some(row=>row.split('\t')[iso] === country)) {
        return res.status(400).json({message:'Выберите страну из словаря дашборда.'});
      }
    }
    command(job => {
      if (!active.has(job.state)) {
        const resume = ['paused','error'].includes(job.state) && job.mode === mode && (job.country || null) === country;
        start(mode,resume ? job.year : new Date().getFullYear()-1,job.resumeAt,job,country);
      }
    });
    return res.status(202).json(status());
  });
  app.post(route + '/stop', guard, (req,res) => {
    command(job => {
      if (['running','waiting','stopping'].includes(job.state) || job.recover) fs.closeSync(fs.openSync(stopFile(job.id),'a'));
    });
    return res.status(202).json(status());
  });
  app.post(route + '/resume', guard, (req,res) => {
    command(job => {
      if (['paused','error'].includes(job.state)) start(job.mode,job.year,job.resumeAt,job,job.country);
    });
    return res.status(202).json(status());
  });
}

module.exports = { installTradeRefresh };
