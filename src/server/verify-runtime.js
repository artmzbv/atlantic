/* eslint-env node */
const fs = require('node:fs');
const path = require('node:path');

const rejectNativeFiles = directory => {
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, item.name);
    if (item.isSymbolicLink()) throw new Error(`Unexpected runtime symlink: ${file}`);
    if (item.isDirectory()) rejectNativeFiles(file);
    else if (/\.(?:node|dll|exe|so(?:\.\d+)*)$/i.test(item.name)) throw new Error(`Native runtime binary cannot be bundled: ${file}`);
  }
};

const verifyRuntime = (directory = __dirname) => {
  const lock = JSON.parse(fs.readFileSync(path.join(directory, 'package-lock.json'), 'utf8'));
  let count = 0;
  for (const [name, details] of Object.entries(lock.packages)) {
    if (!name) continue;
    if (!name.startsWith('node_modules/') || name.split('/').includes('..')) throw new Error('Invalid runtime package path');
    if (details.os || details.cpu || details.hasInstallScript) throw new Error(`Runtime requires a platform-specific installation: ${name}`);
    const installed = JSON.parse(fs.readFileSync(path.join(directory, name, 'package.json'), 'utf8'));
    if (installed.version !== details.version) throw new Error(`Unexpected runtime package version: ${name}`);
    rejectNativeFiles(path.join(directory, name));
    count += 1;
  }
  console.log(`Runtime OK (${count} JavaScript packages)`);
  return count;
};

if (require.main === module) {
  try { verifyRuntime(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { verifyRuntime };
