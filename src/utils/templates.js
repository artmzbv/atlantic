import JSZip from 'jszip';
import template1 from '../data/templates/template_1/layout.json';
import template3 from '../data/templates/template_3/layout.json';
import { exportTemplate } from './exportPptx';
import { worldMapContent } from './worldMap';
import { prepareTemplateContent, prepareTemplateLayout } from './templateContent';

const base = process.env.PUBLIC_URL || '';
export const TEMPLATE_CATALOG = {
  template_1: { id: 'template_1', label: 'Шаблон 1', layout: prepareTemplateLayout(template1), url: `${base}/templates/template_1/template.pptx` },
  template_3: { id: 'template_3', label: 'Шаблон 3', layout: prepareTemplateLayout(template3), url: `${base}/templates/template_3/template.pptx` },
};
export const TEMPLATES = [
  // TEMPLATE_CATALOG.template_1,
  TEMPLATE_CATALOG.template_3,
];
export const resolveTemplate = (selection) => {
  if (Number.isInteger(selection)) return TEMPLATES[selection] || TEMPLATES[0];
  const id = selection === 'template_2' ? 'template_3' : selection;
  return TEMPLATES.find((template) => template.id === id) || TEMPLATES[0];
};
export const templateFileName = (country, template) => `${country.name}_${template.id}.pptx`;
export const countryTemplatesFileName = (country) => `${country.name}_брифы.zip`;

export const renderTemplate = async (country, content, template) => {
  const active = TEMPLATES.find((entry) => entry.id === template?.id);
  if (!active) throw new Error('Шаблон недоступен для выгрузки');
  const snapshot = Object.prototype.hasOwnProperty.call(country, 'mapView')
    ? worldMapContent(content, country, active.layout, country.mapView, { editableLabels: true }) : content;
  const prepared = prepareTemplateContent(country, snapshot, active.layout, { forPowerPoint: true });
  return exportTemplate({ ...country, ...prepared }, active.url, active.layout);
};

// Архив страны содержит все активные макеты.
export const exportCountryTemplates = async ({ country, content, onProgress = () => {} }) => {
  const zip = new JSZip();
  for (const [index, template] of TEMPLATES.entries()) {
    onProgress(index, TEMPLATES.length);
    const file = await renderTemplate(country, content, template);
    zip.file(templateFileName(country, template), new Uint8Array(await file.arrayBuffer()));
  }
  onProgress(TEMPLATES.length, TEMPLATES.length);
  return zip.generateAsync({ type: 'blob', compression: 'STORE' });
};

export const contentForTemplatePage = (content, page) => {
  const own = content.pageOverrides?.[page] || {};
  return {
    ...content,
    text: { ...content.text, ...own.text },
    charts: { ...content.charts, ...own.charts },
    images: { ...content.images, ...own.images },
    tables: { ...content.tables, ...own.tables },
    boxes: { ...(own.boxes || {}) },
    hidden: [...new Set([...(content.hidden || []), ...(own.hidden || [])])],
  };
};
