import template3 from '../data/templates/template_3/layout.json';
import { withTemplateAnnotations } from './templateAnnotations';
import { TREEMAP_LEGACY_OVERLAYS } from './constants/constants';

test('gives the authored population unit a distinct runtime id while preserving its native identity and styling', () => {
  const before = JSON.stringify(template3);
  const source = template3.sheets[0].elements.find(element => element.name === 'TextBox 30');
  expect(TREEMAP_LEGACY_OVERLAYS.has(source.id)).toBe(true);
  const result = withTemplateAnnotations(template3).sheets[0].elements.find(element => element.name === 'TextBox 30');
  expect(result.id).toBe('p1-pop_primary_unit');
  expect(TREEMAP_LEGACY_OVERLAYS.has(result.id)).toBe(false);
  expect(result.name).toBe(source.name);
  expect(result.targetId).toBe(source.targetId);
  expect(result.canonicalId).toBeNull();
  expect(result.sourceId).toBeNull();
  expect(result.semanticName).toBe('pop_primary_unit');
  expect(result.box).toEqual(source.box);
  expect(result.text).toEqual(source.text);
  expect(JSON.stringify(template3)).toBe(before);
});

test('does not rename the same generic field in other templates', () => {
  const element = { id: 'p1-TextBox 30', name: 'TextBox 30', text: { paragraphs: [{ runs: [{ t: 'млн чел' }] }] } };
  const result = withTemplateAnnotations({ templateId: 'template_1', sheets: [{ index: 1, elements: [element] }] });
  expect(result.sheets[0].elements[0].id).toBe(element.id);
});
