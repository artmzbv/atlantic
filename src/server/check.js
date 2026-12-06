/* eslint-env node */
const { renderPdf } = require('./exportPdf');

const checkPdf = async () => {
  const pdf = await renderPdf({ width: 640, height: 360,
    html: '<!doctype html><html><head><meta charset="utf-8"><style>body{font:24px Arial,sans-serif}</style></head>'
      + '<body>Африка – проверка PDF<svg width="180" height="80"><path d="M0 70L80 10L170 40" fill="none" stroke="blue"/></svg></body></html>',
  });
  if (!Buffer.isBuffer(pdf) || !pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('PDF renderer returned an invalid file');
  console.log(`PDF OK (${pdf.length} bytes)`);
};

if (require.main === module) checkPdf().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { checkPdf };
