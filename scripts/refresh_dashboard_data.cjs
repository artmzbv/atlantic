const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const countries = path.join(root, 'src', 'data', 'countries');
const currentBuild = path.join(root, 'build');
const temporary = path.join(root, 'tmp');

function pythonExecutable() {
  const localPython = path.join(os.homedir(), 'AppData', 'Local', 'Python', 'bin', 'python.exe');
  const virtualPython = process.env.VIRTUAL_ENV && path.join(
    process.env.VIRTUAL_ENV, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
  );
  return process.env.ATLANTIC_PYTHON
    || [virtualPython, localPython].find(file => file && fs.existsSync(file))
    || 'python';
}

function run(executable, args, env = process.env) {
  execFileSync(executable, args, { cwd: root, env, stdio: 'inherit', windowsHide: true });
}

function updateDashboard() {
  fs.mkdirSync(temporary, { recursive: true });
  const base = fs.realpathSync(temporary);
  const lockPath = path.join(base, 'data-update.lock');
  const lock = fs.openSync(lockPath, 'wx');
  let operation;
  const previous = new Map();

  try {
    operation = fs.mkdtempSync(path.join(base, 'data-update-'));
    const output = path.join(operation, 'countries');
    const build = path.join(operation, 'build');
    const priorBuild = path.join(operation, 'previous-build');

    run(pythonExecutable(), ['-B', '-X', 'utf8',
      path.join(__dirname, 'refresh_dashboard_data.py'), '--output', output]);
    const changes = fs.readdirSync(output).filter(file => /^(?:[A-Z]{3}|list)\.json$/.test(file));
    for (const file of changes) {
      const target = path.join(countries, file);
      const contents = fs.readFileSync(path.join(output, file));
      const original = fs.existsSync(target) ? fs.readFileSync(target) : null;
      if (original?.equals(contents)) continue;
      previous.set(target, original);
      fs.writeFileSync(target, contents);
    }

    run(process.execPath, [require.resolve('react-scripts/bin/react-scripts.js'), 'build'],
      { ...process.env, BUILD_PATH: build });
    if (!fs.statSync(path.join(build, 'index.html')).isFile()) {
      throw new Error('В сборке отсутствует index.html.');
    }

    const hadBuild = fs.existsSync(currentBuild);
    if (hadBuild && path.relative(currentBuild, fs.realpathSync(currentBuild)) !== "") {
      throw new Error('build должен быть обычной папкой внутри проекта.');
    }
    if (hadBuild) fs.renameSync(currentBuild, priorBuild);
    try {
      fs.renameSync(build, currentBuild);
    } catch (error) {
      if (hadBuild) fs.renameSync(priorBuild, currentBuild);
      throw error;
    }
  } catch (error) {
    for (const [file, contents] of previous) {
      if (contents === null) fs.rmSync(file, { force: true });
      else fs.writeFileSync(file, contents);
    }
    throw error;
  } finally {
    fs.closeSync(lock);
    fs.rmSync(lockPath, { force: true });
    if (operation) {
      const resolved = fs.realpathSync(operation);
      if (path.dirname(resolved) !== base || !path.basename(resolved).startsWith('data-update-')) {
        throw new Error('Не удалось проверить путь временной папки.');
      }
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  }
}

try {
  updateDashboard();
  console.log('Дашборд обновлён. Перезагрузите страницу http://localhost:3002/.');
} catch (error) {
  const message = error.code === 'EEXIST' ? 'Обновление данных уже запущено.' : error.message;
  console.error(message);
  process.exitCode = 1;
}