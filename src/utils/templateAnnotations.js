const canonical = {
  investors_russia_note: 'p1-investors_russia_note',
  investors_source: 'p1-investors_source',
  tourism_source: 'p2-tourism_source',
  pol_source: 'p1-pol_source',
  fdi_stock: 'p1-fdi_stock',
  fdi_stock_year: 'p1-fdi_stock_year',
  fdi_year: 'p1-fdi_year',
  debt_title: 'p1-debt_title',
  debt_caption: 'p1-debt_caption',
  debt_source: 'p1-debt_source',
  benchmark_made_rec_paym_caption: 'p2-benchmark_made_rec_paym_caption',
  datacenters_rank: 'p2-datacenters_rank',
  h_life_exp_value: 'p2-h_life_exp_value',
  h_life_exp_year: 'p2-h_life_exp_year',
  h_life_exp_caption: 'p2-h_life_exp_caption',
  inf_mort_5_value: 'p2-inf_mort_5_value',
  inf_mort_5_year: 'p2-inf_mort_5_year',
  inf_mort_5_caption: 'p2-inf_mort_5_caption',
};

const supplemental = (name, page, donor, box, italic, pad) => ({
  id: canonical[name], name, nameIndex: 1, targetPage: page, targetId: `p${page}-${name}`,
  canonicalId: canonical[name], sourceId: canonical[name], referenceMatched: true,
  kind: 'text', geom: 'rect', box, supplementalText: { donorName: donor.name },
  text: { ...donor.text, pad, wrap: true, paragraphs: [{ align: 'left', bullet: null,
    marginLeft: 0, spaceBefore: 0, spaceAfter: 0,
    runs: [{ ...donor.text.paragraphs[0].runs[0], t: '', b: false, i: italic }] }] },
});

// Добавленные подписи используют оформление соседних авторских источников.
export const withTemplateAnnotations = (layout) => ({
  ...layout,
  sheets: (layout.sheets || []).map((sheet) => {
    const elements = (sheet.elements || []).map((element) => {
      const text = (element.text?.paragraphs || []).flatMap(paragraph => paragraph.runs || []).map(run => run.t || '').join('').trim();
      const referenceText = (element.text?.paragraphs || []).map(paragraph =>
        (paragraph.runs || []).map(run => run.t || '').join('')).join('\n');
      if (layout.templateId === 'template_3' && sheet.index === 3 && element.name === 'Rectangle 746' && text) {
        return { ...element, referenceStructural: true, referenceLabel: referenceText };
      }
      if (layout.templateId === 'template_1' && element.name === 'TextBox 4018') {
        return { ...element, semanticName: 'fixed_internet_world_reference', canonicalId: null, sourceId: null,
          referenceMatched: false, referenceStructural: true, referenceLabel: referenceText };
      }
      if (layout.templateId === 'template_3' && sheet.index === 1
        && ['tertiary_sub_saharan_africa_caption', 'gov_sub_saharan_africa_caption'].includes(element.name)) {
        const yearKey = element.name === 'gov_sub_saharan_africa_caption' ? 'gov_world_year'
          : element.box[0] >= 250 ? 'tertiary_world_year'
            : element.box[1] < 1350 ? 'primary_world_year' : 'secondary_world_year';
        return { ...element, id: element.targetId || element.id, semanticName: yearKey,
          canonicalId: 'p2-' + yearKey, sourceId: 'p2-' + yearKey,
          referenceMatched: true, referenceStructural: false, referenceLabel: undefined };
      }
      if (layout.templateId === 'template_3' && sheet.index === 1
        && ((element.name === 'median_speed_fixed_internet_ookla' && /среднее по миру/iu.test(text))
          || element.name === 'beds_per_10000_year')) {
        const metric = element.name === 'beds_per_10000_year' ? (element.nameIndex > 1 ? 'inf_mort_world_year_reference' : 'beds_world_year_reference')
          : element.box[1] >= 1350 ? 'beds_world_reference' : 'inf_mort_world_reference';
        return { ...element, id: element.targetId || `p${sheet.index}-${metric}`, semanticName: metric,
          canonicalId: null, sourceId: null, referenceMatched: false, referenceStructural: true, referenceLabel: referenceText };
      }
      const authoredFixedSpeed = element.name === 'fixed_internet_world_reference';
      const legacyFixedSpeed = element.name === 'median_speed_fixed_internet_ookla'
        && element.nameIndex > 1 && /среднее по миру/iu.test(text);
      if (layout.templateId === 'template_3' && (authoredFixedSpeed || legacyFixedSpeed)) {
        return { ...element, id: element.targetId || `${element.id}_world`,
          semanticName: 'fixed_internet_world_reference', canonicalId: null, sourceId: null,
          referenceMatched: false, referenceStructural: true, referenceLabel: referenceText };
      }
      if (layout.templateId === 'template_3' && [
        'price_mob_internet_benchmark', 'price_mob_internet_world_caption', 'fixed_internet_world_caption',
        'benchmark_made_rec_paym_authored_caption', 'datacenters_rank_caption',
      ].includes(element.name)) {
        return { ...element, referenceStructural: true, referenceLabel: referenceText };
      }
      if (layout.templateId === 'template_3' && element.name === 'digit_source'
        && /World Bank/iu.test(text) && /Data Center Map/iu.test(text)) {
        return { ...element, ...(element.text.paragraphs.length === 1
          ? { structural: false, referenceStructural: false } : { referenceStructural: true }),
          referenceLabel: referenceText };
      }
      if (layout.templateId === 'template_1' && element.name === 'TextBox 4017') {
        return { ...element, semanticName: 'median_speed_fixed_internet_ookla_year',
          canonicalId: 'p2-median_speed_fixed_internet_ookla_year', sourceId: 'p2-median_speed_fixed_internet_ookla_year',
          referenceLabel: undefined, referenceStructural: false, referenceMatched: true };
      }
      if (layout.templateId === 'template_1' && element.name === 'TextBox 4024') {
        return { ...element, semanticName: 'benchmark_made_rec_paym_caption',
          canonicalId: canonical.benchmark_made_rec_paym_caption, sourceId: canonical.benchmark_made_rec_paym_caption,
          referenceMatched: true, referenceStructural: false, referenceLabel: undefined };
      }
      if (layout.templateId === 'template_3' && sheet.index === 1 && element.name === 'TextBox 30'
        && /^(?:млн|тыс\.) чел\.?$/.test(text)) {
        return { ...element, id: 'p1-pop_primary_unit', semanticName: 'pop_primary_unit',
          canonicalId: null, sourceId: null, referenceMatched: false,
          referenceStructural: true, referenceLabel: text };
      }
      if (/^(?:млн чел\.?|тыс\. чел\.?|лет|Доля населения, %)$/.test(text)) {
        return { ...element, referenceStructural: true, referenceLabel: text,
          ...(/^(?:млн|тыс\.) чел\.?$/.test(text) ? { semanticName: 'pop_primary_unit' } : {}) };
      }
      return canonical[element.name]
        ? { ...element, canonicalId: canonical[element.name], sourceId: canonical[element.name], referenceMatched: true }
        : element;
    });
    if (layout.templateId === 'template_1') {
      const donor = elements.find(element => element.name === 'investors_source');
      if (donor && !elements.some(element => element.name === 'investors_russia_note')) {
        elements.push(supplemental('investors_russia_note', sheet.index, donor,
          [282, 900, 133, 48], false, [0, 0, 0, 0]));
      }
      const politics = elements.find(element => element.name === 'pol_text');
      const politicsStyle = elements.find(element => element.name === 'sources_metrics');
      if (politics && politicsStyle && !elements.some(element => element.name === 'pol_source')) {
        elements.push(supplemental('pol_source', sheet.index, politicsStyle,
          [57.27, 648.08, 307.65, 19.39], true, [9.6, 4.8, 9.6, 4.8]));
      }
      const tourism = elements.find(element => element.name === 'tourism_note');
      if (tourism && !elements.some(element => element.name === 'tourism_source')) {
        elements.push(supplemental('tourism_source', sheet.index, tourism,
          [359.46, 735.6, 443.25, 19.39], true, [9.6, 4.8, 9.6, 4.8]));
      }
    }
    if (layout.templateId === 'template_3') {
      const donor = elements.find(element => element.semanticName === 'fixed_internet_world_reference');
      const authoredBenchmark = elements.some(element => element.name === 'benchmark_made_rec_paym_value'
        && element.text?.paragraphs?.length > 1);
      const hasCaption = elements.some(element => ['benchmark_made_rec_paym_caption',
        'benchmark_made_rec_paym_authored_caption'].includes(element.name));
      if (donor && !authoredBenchmark && !hasCaption) {
        const caption = supplemental('benchmark_made_rec_paym_caption', sheet.index, donor,
          [846.26, 1080, 89, 20], false, [0, 0, 0, 0]);
        caption.text.paragraphs[0].runs[0] = { ...caption.text.paragraphs[0].runs[0], sz: 8, color: '#A19491' };
        elements.push(caption);
      }
    }
    if (['template_1', 'template_3'].includes(layout.templateId)) {
      const donor = elements.find(element => element.name === 'top_com_10_rank');
      if (donor) for (let index = 11; index <= 20; index += 1) {
        const name = 'top_com_' + index + '_rank';
        if (elements.some(element => element.name === name)) continue;
        const id = 'p1-' + name;
        const rank = supplemental(name, sheet.index, donor, [...donor.box], false, [0, 0, 0, 0]);
        elements.push({ ...rank, id, canonicalId: id, sourceId: id });
      }
    }
    return { ...sheet, elements };
  }),
});
