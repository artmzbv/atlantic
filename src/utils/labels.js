const LABELS = {
  "title": "Мини-бриф по стране",
  "sheet": "Дашборд",
  "slide": "Слайд",
  "page": "Лист",
  "country": "Страна",
  "search": "Поиск страны…",
  "nothing": "Ничего не найдено",
  "note": "Заметка",
  "download": "Скачать PPTX",
  "busy": "Собираю…",
  "failed": "Не удалось собрать файл",
  "fileSuffix": "лист",
  "downloadPdf": "Скачать PDF",
  "menuOne": "Эта страна – два шаблона",
  "menuPdfHint": "векторный PDF без окна печати",
  "menuAll": "Все страны – два шаблона",
  "menuAllHint": "два PPTX на страну · ZIP",
  "menuAllOne": "Все страны – общие презентации",
  "menuAllOneHint": "раздел на страну",
  "menuAllOne3": "Все страны – один PPTX с листом 3",
  "allOneSheet3Suffix": "с_листом_3",
  "allOneBusy": "Страны: {done} из {total}",
  "allOneEmpty": "Ни одна страна не собралась",
  "tocTitle": "Содержание",
  "tocBack": "К содержанию ↑",
  "allOneFailed": "Не вошли: {names}",
  "allBusy": "Архив: {done} из {total}",
  "allStop": "Нажмите, чтобы остановить",
  "allName": "Все_страны",
  "allFailed": "Не выгрузились {count} – список в errors.txt в архиве",
  "empty": "У страны «{name}» контент ещё не заполнен – показан каркас листа."
};

export const ui = (key, values = {}) => {
  const text = LABELS[key] || key;
  return text.replace(/\{(\w+)\}/g, (match, name) => (name in values ? values[name] : match));
};

export const templateUrl = () => `${process.env.PUBLIC_URL || ''}/sheet/template.pptx`;
export const sheetFileName = (country) => `${country.name}_лист.pptx`;
