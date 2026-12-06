import sheetLayout from '../data/sheet/layout.json';
import slideLayout from '../data/slide/layout.json';

const layouts = { sheetLayout, slideLayout };
export const slideLayouts = () => layouts;
export const slideTemplates = () => {
  const base = process.env.PUBLIC_URL || '';
  return { slide: `${base}/slide/slide_1.pptx`, sheet: `${base}/sheet/template.pptx` };
};
