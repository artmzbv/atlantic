// PDF сразу файлом, без окна печати: каждая страница — снимок нарисованного
// листа или слайда в натуральную величину (html-to-image), собранные в PDF
// того же размера (jspdf): лист дашборда — A3, слайд — 16:9. Снимок
// втрое плотнее экрана — для печати хватает; текст в PDF — часть картинки.
import { toJpeg } from 'html-to-image';
import { jsPDF } from 'jspdf';

const PIXEL_RATIO = 3;

// служебное поверх слайда — зоны клика и открытое меню — в PDF не попадает
const keep = (node) => !(node.classList && (node.classList.contains('slide__slot')
  || node.classList.contains('direction-menu')));

// nodes — страницы (корни листа или слайда), width × height — их размер
// в px макета; масштаб экрана с корня снимается.
export const pagesToPdf = async (nodes, width, height, fileName) => {
  const orientation = width > height ? 'landscape' : 'portrait';
  const pdf = new jsPDF({
    orientation, unit: 'px', format: [width, height], hotfixes: ['px_scaling'], compress: true,
  });
  for (let index = 0; index < nodes.length; index += 1) {
    if (index) pdf.addPage([width, height], orientation);
    // страницы снимаются по очереди: так меньше памяти
    // eslint-disable-next-line no-await-in-loop
    const image = await toJpeg(nodes[index], {
      quality: 0.92,
      pixelRatio: PIXEL_RATIO,
      width,
      height,
      backgroundColor: '#ffffff',
      style: { transform: 'none', left: '0', top: '0' },
      filter: keep,
    });
    // своё имя у каждой страницы: иначе jspdf принимал одинаковые по началу
    // картинки за одну и ставил первую на все страницы
    pdf.addImage(image, 'JPEG', 0, 0, width, height, `page${index + 1}`, 'FAST');
  }
  pdf.save(fileName);
};

// Дождаться, пока страницы нарисованы и картинки (карты) загружены.
export const pagesReady = async (selector, count, timeout = 15000) => {
  const start = Date.now();
  let nodes = [];
  while (Date.now() - start < timeout) {
    nodes = Array.from(document.querySelectorAll(selector));
    if (nodes.length >= count) break;
    // eslint-disable-next-line no-await-in-loop
    await new Promise((resolve) => { setTimeout(resolve, 100); });
  }
  await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
  await Promise.all(nodes.flatMap((node) => Array.from(node.querySelectorAll('img')))
    .filter((image) => !image.complete)
    .map((image) => new Promise((resolve) => {
      image.addEventListener('load', resolve, { once: true });
      image.addEventListener('error', resolve, { once: true });
    })));
  return nodes;
};
