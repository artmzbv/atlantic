const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });
const stage = fs.mkdtempSync(path.join(dist, 'af-stage-'));
const archive = path.join(dist, 'af-deploy.tar.gz');
try {
  if (process.argv.includes('--reuse-frontend')) {
    // Только для перепаковки серверной части при неизменённой веб-сборке.
    execFileSync('tar', ['-xzf', archive, '-C', stage, './build'], { stdio: 'inherit' });
  } else {
    execFileSync(process.execPath, [path.join(root, 'node_modules/react-scripts/bin/react-scripts.js'), 'build'], {
      cwd: root, stdio: 'inherit', env: { ...process.env, BUILD_PATH: path.join(stage, 'build') },
    });
  }
  fs.mkdirSync(path.join(stage, 'server'));
  for (const file of ['index.js', 'exportPdf.js', 'check.js', 'verify-runtime.js', 'package.json', 'package-lock.json']) {
    fs.copyFileSync(path.join(root, 'src/server', file), path.join(stage, 'server', file));
  }
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'src/server/package-lock.json'), 'utf8'));
  for (const [name, details] of Object.entries(lock.packages)) {
    if (!name) continue;
    if (!name.startsWith('node_modules/') || name.split('/').includes('..') || details.os || details.cpu || details.hasInstallScript) {
      throw new Error(`Cannot create a portable runtime for ${name}`);
    }
    const source = path.join(root, name);
    const installed = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
    if (installed.version !== details.version) throw new Error(`Run npm ci before packaging: ${name}`);
    fs.cpSync(source, path.join(stage, 'server', name), { recursive: true,
      filter: file => file === source || path.basename(file) !== 'node_modules' });
  }
  execFileSync(process.execPath, [path.join(stage, 'server/verify-runtime.js')], { stdio: 'inherit' });
  fs.cpSync(path.join(root, 'deploy'), path.join(stage, 'deploy'), { recursive: true });
  execFileSync('tar', ['-czf', archive, '-C', stage, '.'], { stdio: 'inherit' });
  console.log(`Deployment archive: ${archive}`);
} finally {
  const resolvedStage = fs.realpathSync(stage);
  const resolvedDist = fs.realpathSync(dist);
  if (!resolvedStage.startsWith(resolvedDist + path.sep)) throw new Error('Invalid staging directory');
  fs.rmSync(resolvedStage, { recursive: true, force: true });
}
