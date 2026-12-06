import { blankNumberLevels } from './exportPptx';

const C='http://schemas.openxmlformats.org/drawingml/2006/chart';
const chart=()=>new DOMParser().parseFromString(`<c:chartSpace xmlns:c="${C}"><c:multiLvlStrCache>
<c:lvl><c:pt idx="0"><c:v>Ресурсы</c:v></c:pt><c:pt idx="1"><c:v>Использование</c:v></c:pt></c:lvl>
<c:lvl><c:pt idx="0"><c:v>5</c:v></c:pt><c:pt idx="2"><c:v>4</c:v></c:pt></c:lvl>
</c:multiLvlStrCache><c:numCache><c:pt idx="0"><c:v>-6.7025182</c:v></c:pt></c:numCache></c:chartSpace>`,'application/xml');
const levels=doc=>Array.from(doc.getElementsByTagNameNS(C,'lvl'));
const values=node=>Array.from(node.getElementsByTagNameNS(C,'v')).map(value=>value.textContent);
test('agro keeps group boundaries as invisible labels without changing numeric data',()=>{
  const doc=chart();blankNumberLevels(doc,true);
  expect(values(levels(doc)[0])).toEqual(['Ресурсы','Использование']);
  expect(values(levels(doc)[1])).toEqual(['\u00a0','\u00a0']);
  expect(Array.from(levels(doc)[1].getElementsByTagNameNS(C,'pt')).map(node=>node.getAttribute('idx'))).toEqual(['0','2']);
  expect(values(doc.getElementsByTagNameNS(C,'numCache')[0])).toEqual(['-6.7025182']);
});
test('other charts retain the existing blank-number behavior',()=>{
  const doc=chart();blankNumberLevels(doc);
  expect(values(levels(doc)[1])).toEqual(['','']);
  expect(values(doc.getElementsByTagNameNS(C,'numCache')[0])).toEqual(['-6.7025182']);
});
