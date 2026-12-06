const fs = require('node:fs');
const path = require('node:path');
const { loadCountry } = require('./export_pptx.cjs');
const { fillStats } = require('../src/utils/coverage');
const { baseContent } = require('../src/utils/countryContent');
const { TEMPLATES, renderTemplate, templateFileName } = require('../src/utils/templates');
const listing = require('../src/data/countries/list.json');
const countries = listing.map(entry => loadCountry(entry.code));
const complete = fillStats(countries).filter(country => country.percent === 100);

async function main() {
  if (process.argv.includes('--list')) {
    console.log(JSON.stringify(complete.map(({ code, name }) => ({ code, name })), null, 2));
    return;
  }
  const output = process.argv[2];
  if (!output) throw new Error('node scripts/export_complete.cjs ПАПКА');
  fs.mkdirSync(output, { recursive: true });
  for (const [index, entry] of complete.entries()) {
    const country = countries.find(item => item.code === entry.code);
    const content = baseContent(country);
    for (const template of TEMPLATES) {
      const blob = await renderTemplate(country, content, template);
      fs.writeFileSync(path.join(output, templateFileName(country, template)),
        Buffer.from(await blob.arrayBuffer()), { flag: 'wx' });
    }
    console.log(`${index + 1}/${complete.length} ${country.name}`);
  }
  console.log(`Готово: ${complete.length * TEMPLATES.length} PPTX в ${path.resolve(output)}`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
