import JSZip from 'jszip';
import { COUNTRIES } from '../data/countries';
import { baseContent } from './countryContent';
import { loadEdits } from './edits';
import { createMerger } from './mergePptx';
import { TEMPLATES, renderTemplate, templateFileName } from './templates';
import { ui } from './labels';

export const exportableCountries = (countries) => countries.filter((country) => country.hasContent);
export const allFileName = () => TEMPLATES.length === 1 ? allTemplateFileName(TEMPLATES[0]) : 'Все_страны_два_шаблона.zip';
export const allOneFileName = () => TEMPLATES.length === 1
  ? `Все_страны_${TEMPLATES[0].id}_общая_презентация.zip` : 'Все_страны_общие_презентации.zip';
export const allTemplateFileName = (template) => `Все_страны_${template.id}.zip`;
export const everythingFileName = allFileName;

export const exportAll = async ({
  countries = COUNTRIES, onProgress = () => {}, isStopped = () => false,
  templates = TEMPLATES, flat = false, worldMapViews,
}) => {
  const list = exportableCountries(countries);
  const total = list.length * templates.length;
  const zip = new JSZip();
  const failed = [];
  let done = 0;
  for (const country of list) {
    const content = baseContent(country, loadEdits(country.code));
    for (const template of templates) {
      if (isStopped()) return null;
      onProgress(done, total);
      try {
        zip.file(`${flat ? '' : `${country.name}/`}${templateFileName(country, template)}`,
          await renderTemplate(worldMapViews ? { ...country, mapView: worldMapViews[country.code] } : country, content, template));
      } catch (error) {
        failed.push(`${country.name} · ${template.label}: ${error.message}`);
      }
      done += 1;
    }
  }
  onProgress(done, total);
  if (isStopped()) return null;
  if (failed.length) zip.file('errors.txt', failed.join('\r\n'));
  return { blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }), failed };
};

export const exportAllTemplate = async ({ template, ...options }) => {
  const selected = TEMPLATES.find((item) => item.id === template?.id);
  if (!selected) throw new Error('Выберите шаблон для выгрузки стран');
  return exportAll({ ...options, templates: [selected], flat: true });
};

export const exportEverything = exportAll;

// Для каждого макета собирается своя общая презентация всех стран.
export const exportAllOne = async ({
  countries, onProgress = () => {}, isStopped = () => false, worldMapViews,
}) => {
  const list = [...exportableCountries(countries)].sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const total = list.length * TEMPLATES.length;
  const zip = new JSZip();
  const failed = [];
  let done = 0;
  let written = 0;
  for (const template of TEMPLATES) {
    let merger = null;
    for (const country of list) {
      if (isStopped()) return null;
      onProgress(done, total);
      try {
        const content = baseContent(country, loadEdits(country.code));
        const file = await renderTemplate(worldMapViews ? { ...country, mapView: worldMapViews[country.code] } : country, content, template);
        if (merger) await merger.append(file, { sectionName: country.name });
        else merger = await createMerger(file, { sectionName: country.name, offSlide: true });
      } catch (error) {
        failed.push(`${country.name} · ${template.label}: ${error.message}`);
      }
      done += 1;
    }
    if (merger) {
      const { file } = await merger.finish({
        sections: true,
        toc: { title: ui('tocTitle') },
        back: { color: '595959', right: 0.9525, top: 0.016, text: ui('tocBack'), size: 10 },
      });
      zip.file(`Все_страны_${template.id}.pptx`, file);
      written += 1;
    }
  }
  if (!written) throw new Error(ui('allOneEmpty'));
  onProgress(done, total);
  if (isStopped()) return null;
  if (failed.length) zip.file('errors.txt', failed.join('\r\n'));
  return { blob: await zip.generateAsync({ type: 'blob', compression: 'STORE' }), failed };
};

export const saveBlob = (blob, fileName) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};
