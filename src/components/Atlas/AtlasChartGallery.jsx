import React, { useId, useMemo, useState } from 'react';
import {
  Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, Pie, PieChart,
  ResponsiveContainer, Tooltip, Treemap, XAxis, YAxis,
} from 'recharts';
import { METRICS, briefSource, countryMetric } from '../../utils/atlasData';
import { CHART_COLORS, chartNumber, countryCharts, seriesNumber } from '../../utils/atlasCharts';
import Icon from './AtlasIcon';

const AXIS_TEXT = { fontSize: 11, fill: 'var(--atlas-text-secondary)' };
const isNumber = value => typeof value === 'number' && Number.isFinite(value);

const ChartTooltip = ({ active, payload, label, model }) => {
  if (!active || !payload?.length) return null;
  return <div className="atlas-tooltip">
    {label !== undefined && <strong>{model.rows.find(row => row.index === Number(label))?.label || label}</strong>}
    {payload.filter(item => isNumber(item.value)).map((item, index) => {
      const series = model.series.find(series => series.key === item.dataKey);
      return <div className="atlas-tooltip__row" key={`${item.dataKey}-${index}`}>
        <i className="atlas-swatch" style={{ background: item.color || item.payload?.color }} />
        <span>{item.name || series?.name || 'Значение'}: <b>{series ? seriesNumber(series, item.value, item.payload?.index) : chartNumber(item.value, model.format)}</b></span>
      </div>;
    })}
  </div>;
};

const Legend = ({ items, values = false, format }) => <ul className={`atlas-chart__legend${values ? ' atlas-chart__legend_values' : ''}`}>
  {items.filter(item => item.name).map((item, index) => <li className="atlas-chart__legend-item" key={`${item.name}-${index}`}>
    <i className="atlas-swatch" style={{ background: item.color }} />
    <span className="atlas-chart__legend-name">{item.name}</span>
    {values && <strong className="atlas-chart__legend-value">{chartNumber(item.value, format)}</strong>}
  </li>)}
</ul>;

const CategoryTick = ({ x, y, payload, rows, maxLines = 3 }) => {
  const label = rows.find(row => row.index === Number(payload.value))?.label || '';
  const lines = [''];
  label.split(/\s+/).forEach(word => {
    const last = lines.length - 1;
    if (lines[last].length + word.length > 25 && lines[last]) lines.push(word);
    else lines[last] += `${lines[last] ? ' ' : ''}${word}`;
  });
  const shown = lines.slice(0, maxLines);
  if (lines.length > maxLines) shown[maxLines - 1] += '…';
  return <text x={x - 5} y={y} textAnchor="end" {...AXIS_TEXT}>
    <title>{label}</title>
    {shown.map((line, index) => <tspan key={index} x={x - 5} dy={index ? 13 : 4 - (shown.length - 1) * 6.5}>{line}</tspan>)}
  </text>;
};

const GroupedCategoryTick = ({ x, y, height, visibleTicksCount, index, payload, rows }) => {
  const row = rows.find(item => item.index === Number(payload.value));
  if (!row) return null;
  const first = rows[index - 1]?.group?.key !== row.group.key;
  const band = height / visibleTicksCount;
  return <g>
    <text x={x - 5} y={y + 4} textAnchor="end" {...AXIS_TEXT}>{row.category}</text>
    {first && <>
      <CategoryTick x={x - 112} y={y + band / 2} payload={payload}
        rows={[{ index: row.index, label: row.group.name }]} />
      <line x1={4} x2={x + 8} y1={y - band / 2} y2={y - band / 2} stroke="var(--atlas-stroke)" />
    </>}
    {index === rows.length - 1 && <line x1={4} x2={x + 8} y1={y + band / 2} y2={y + band / 2} stroke="var(--atlas-stroke)" />}
  </g>;
};

const TreeCell = ({ x, y, width, height, name, value, color, depth, format }) => {
  if (!depth || !name) return null;
  const short = name.split(' / ').pop();
  const count = Math.max(1, Math.floor((width - 16) / 6));
  return <g>
    <title>{name}: {chartNumber(value, format)}</title>
    <rect x={x} y={y} width={width} height={height} fill={color || CHART_COLORS[0]} stroke="#fff" strokeWidth={2} />
    {width > 65 && height > 38 && <>
      <text x={x + 8} y={y + 19} fill="#fff" fontSize={11} paintOrder="stroke" stroke="rgba(16,32,57,.45)" strokeWidth={2}>
        {short.length > count ? `${short.slice(0, Math.max(1, count - 1))}…` : short}
      </text>
      <text x={x + 8} y={y + 35} fill="#fff" fontSize={11} paintOrder="stroke" stroke="rgba(16,32,57,.45)" strokeWidth={2}>{chartNumber(value, format)}</text>
    </>}
  </g>;
};

const SegmentLabel = ({ x, y, width, height, value, format, color }) => {
  if (!isNumber(value) || value <= 0) return null;
  const label = chartNumber(value, format);
  if (width < label.length * 6.5 + 12 || height < 16) return null;
  return <text x={x + width / 2} y={y + height / 2} textAnchor="middle" dominantBaseline="central"
    fontSize={11} fill={['#C0DAEE', '#BFBFBF', '#D9D9D9'].includes(color) ? '#102039' : '#fff'}>{label}</text>;
};

const ChartPlot = ({ model }) => {
  if (model.kind === 'treemap') return <div className="atlas-chart__plot">
    <ResponsiveContainer width="100%" height="100%">
      <Treemap data={model.nodes.filter(node => node.value > 0)} dataKey="value" nameKey="name"
        isAnimationActive={false} content={<TreeCell format={model.format} />} />
    </ResponsiveContainer>
  </div>;
  if (model.kind === 'pie' || model.kind === 'doughnut') {
    const slices = model.categories.map((name, index) => ({
      name, value: model.series[0]?.values[index] ?? null,
      color: model.series[0]?.points[index] || CHART_COLORS[index % CHART_COLORS.length],
    }));
    return <>
      <div className="atlas-chart__plot atlas-chart__plot_pie">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={slices.filter(item => isNumber(item.value) && item.value > 0)} dataKey="value" nameKey="name"
              innerRadius={model.kind === 'doughnut' ? '52%' : 0} outerRadius="85%" isAnimationActive={false} stroke="#fff" strokeWidth={2}>
              {slices.filter(item => isNumber(item.value) && item.value > 0).map((item, index) => <Cell key={index} fill={item.color} />)}
            </Pie>
            <Tooltip content={<ChartTooltip model={model} />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <Legend items={slices} values format={model.format} />
    </>;
  }
  const rows = model.horizontal ? [...model.rows].reverse() : model.rows;
  const secondary = model.series.some(series => series.secondary);
  const totals = model.trade && model.extras[0];
  const height = model.horizontal ? Math.max(200, rows.length * (model.trade ? 32 : 44) + 42) : 300;
  const numericAxis = {
    type: 'number', tick: AXIS_TEXT, axisLine: false, tickLine: false,
    tickFormatter: value => chartNumber(value, model.format),
    ...(model.fullPercent ? { domain: [0, 1], ticks: [0, 0.25, 0.5, 0.75, 1], allowDataOverflow: true } : {}),
    ...(model.axisMax ? { domain: [0, model.axisMax], ticks: model.axisTicks } : {}),
  };
  return <>
    <Legend items={model.series} />
    {totals && <p className="atlas-chart__totals-heading">Объём, млн долл. США</p>}
    <div className="atlas-chart__scroll">
    <div className={`atlas-chart__plot${model.grouped ? ' atlas-chart__plot_grouped' : ''}${model.trade ? ' atlas-chart__plot_trade' : ''}`} style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} layout={model.horizontal ? 'vertical' : 'horizontal'}
          margin={{ top: 12, right: secondary ? 12 : 20, bottom: 12, left: 4 }} barCategoryGap="28%">
          <CartesianGrid stroke="var(--atlas-stroke)" horizontal={!model.horizontal} vertical={model.horizontal} />
          {model.horizontal ? <>
            <XAxis {...numericAxis} />
            <YAxis type="category" dataKey="index" yAxisId="left" width={model.grouped ? 285 : 165} interval={0}
              tick={model.grouped ? <GroupedCategoryTick rows={rows} /> : <CategoryTick rows={rows} maxLines={model.trade ? 2 : 3} />} axisLine={false} tickLine={false} />
          </> : <>
            <XAxis dataKey="index" type="category" tickFormatter={value => rows.find(row => row.index === Number(value))?.label || ''}
              interval="preserveStartEnd" tick={AXIS_TEXT} axisLine={false} tickLine={false} minTickGap={14} />
            <YAxis {...numericAxis} yAxisId="left" width={62} />
          </>}
          {secondary && <YAxis {...numericAxis} yAxisId="right" orientation="right" width={48} tickFormatter={value => chartNumber(value, '0')} />}
          {totals && <YAxis type="category" dataKey="index" yAxisId="totals" orientation="right" width={68} interval={0}
            tick={{ ...AXIS_TEXT, fontWeight: 600, fill: 'var(--atlas-text)' }}
            tickFormatter={index => totals.values[index] || '—'} axisLine={false} tickLine={false} />}
          <Tooltip content={<ChartTooltip model={model} />} />
          {model.series.map(series => series.kind === 'line' ? <Line
            key={series.key} dataKey={series.key} name={series.name || model.title} yAxisId={series.secondary ? 'right' : 'left'}
            stroke={series.color} strokeWidth={2} dot={{ r: 2.5, fill: series.color }} type="linear"
            connectNulls={false} isAnimationActive={false}
          /> : <Bar key={series.key} dataKey={series.key} name={series.name || model.title} yAxisId="left"
            stackId={model.stacked ? 'values' : undefined} fill={series.color} maxBarSize={60} isAnimationActive={false}>
            {rows.map(row => <Cell key={row.index} fill={series.points[row.index] || series.color} />)}
            {model.segmentLabels && <LabelList dataKey={series.key} content={({ index, ...props }) =>
              series.hiddenLabels.includes(rows[index]?.index) ? null : <SegmentLabel {...props}
                format={series.pointFormats[rows[index]?.index] || series.format} color={series.color} />} />}
          </Bar>)}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
    </div>
    {model.foodTotals.some(Boolean) && <div className="atlas-chart__totals">
      {model.foodTotals.map((total, index) => total && <span key={index}>{model.categories[index]}: <strong>{total.replace(/\s*(?:ккал|kcal)(?=\s|$)/gi, '')}</strong></span>)}
    </div>}
  </>;
};

const ChartTable = ({ model }) => <div className="atlas-chart__data">
  <div className="atlas-table-wrap">
    <table className="atlas-table atlas-chart__table">
      <caption className="atlas-sr-only">{model.title}{model.unit ? `, ${model.unit}` : ''}</caption>
      <thead><tr>
        <th className="atlas-table__heading atlas-table__heading_name">{model.kind === 'treemap' ? 'Категория' : 'Категория / год'}</th>
        {model.kind === 'treemap' ? <th className="atlas-table__heading">{model.unit}</th> : model.series.map(series =>
          <th key={series.key} className="atlas-table__heading">{series.name || 'Значение'}</th>)}
        {model.extras.map(extra => <th key={extra.name} className="atlas-table__heading">{extra.name}</th>)}
      </tr></thead>
      <tbody>{model.kind === 'treemap' ? model.nodes.map((node, index) => <tr key={index}>
        <th scope="row" className="atlas-table__cell atlas-table__cell_name">{node.name}</th>
        <td className="atlas-table__cell">{chartNumber(node.rawValue, model.format)}</td>
      </tr>) : (model.horizontal ? [...model.rows].reverse() : model.rows).map(row => <tr key={row.index}>
        <th scope="row" className="atlas-table__cell atlas-table__cell_name">{row.label}</th>
        {model.series.map(series => <td key={series.key} className="atlas-table__cell">{seriesNumber(series, row[series.key], row.index)}</td>)}
        {model.extras.map(extra => <td key={extra.name} className="atlas-table__cell">{extra.values[row.index] || 'Нет данных'}</td>)}
      </tr>)}</tbody>
    </table>
  </div>
</div>;

const ChartViews = ({ view, onView, title, panelId }) => <div className="atlas-chart__views" role="group" aria-label={`Вид: ${title}`}>
  {[['chart', 'График'], ['table', 'Таблица']].map(([key, label]) => <button key={key} type="button"
    className="atlas-chart__view" aria-label={`${label}: ${title}`} title={label}
    aria-pressed={view === key} aria-controls={panelId} onClick={() => onView(key)}>
    <Icon name={key} size={16} />
  </button>)}
</div>;

const ChartCard = ({ model }) => {
  const [view, setView] = useState('chart');
  const panelId = useId();
  return <article className={`atlas-chart atlas-chart_card${model.horizontal && model.rows.length > 5 && !model.trade ? ' atlas-chart_wide' : ''}`} data-chart-id={model.id}>
  <div className="atlas-chart__heading"><h3 className="atlas-chart__title">{model.title}</h3>
    <ChartViews view={view} onView={setView} title={model.title} panelId={panelId} />
  </div>
  {(model.note || model.unit) && <p className="atlas-chart__note">{model.note || model.unit}</p>}
  {model.note && model.unit && !model.note.includes(model.unit) && <p className="atlas-chart__unit">{model.unit}</p>}
  <div role="group" aria-label={model.title} id={panelId}>
    {view === 'chart' ? <ChartPlot model={model} /> : <ChartTable model={model} />}
  </div>
  {model.source && <p className="atlas-source">{model.source}</p>}
</article>;
};

const DigitalChart = ({ country }) => {
  const [view, setView] = useState('chart');
  const panelId = useId();
  const title = 'Доступ к цифровым сервисам';
  const rows = METRICS.filter(item => item.topic === 'digital').map(item => ({ ...item, ...countryMetric(country, item.key) }));
  return <article className="atlas-chart atlas-chart_card" data-chart-id="atlas-digital">
    <div className="atlas-chart__heading"><h3 className="atlas-chart__title">{title}</h3>
      <ChartViews view={view} onView={setView} title={title} panelId={panelId} />
    </div>
    <p className="atlas-chart__note">Доля населения, %. Годы указаны у каждого показателя.</p>
    <div id={panelId} role="group" aria-label={title}>
    {view === 'chart' ? <div className="atlas-bars">
      {rows.map((row, index) => <div className="atlas-bars__row" key={row.key}>
        <div className="atlas-bars__label"><span>{row.label} · {row.year}</span><strong className="atlas-bars__value">{row.display}{row.value === null ? '' : '%'}</strong></div>
        <div className="atlas-bars__track"><i className="atlas-bars__fill" style={{ width: `${Math.min(Math.max(row.value || 0, 0), 100)}%`, background: CHART_COLORS[index] }} /></div>
      </div>)}
    </div> : <div className="atlas-table-wrap"><table className="atlas-table atlas-chart__table">
      <caption className="atlas-sr-only">{title}</caption>
      <thead><tr>{['Показатель', 'Доля населения', 'Год'].map(label => <th className="atlas-table__heading" key={label}>{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={row.key}>
        <th scope="row" className="atlas-table__cell atlas-table__cell_name">{row.label}</th>
        <td className="atlas-table__cell">{row.display}{row.value === null ? '' : '%'}</td>
        <td className="atlas-table__cell">{row.year}</td>
      </tr>)}</tbody>
    </table></div>}
    </div>
    <p className="atlas-source">{briefSource(country, 'p2-digit_source')}</p>
  </article>;
};

const CountryCharts = ({ country, topic }) => {
  const charts = useMemo(() => countryCharts(country).filter(chart => chart.topic === topic), [country, topic]);
  if (topic === 'digital') return <div className="atlas-chart-grid"><DigitalChart country={country} /></div>;
  if (!charts.length) return <p className="atlas-chart-empty">В данных этой страны нет заполненных графиков по выбранной теме.</p>;
  const imports = charts.find(chart => chart.id === 'p1-import_chart');
  const exports = charts.find(chart => chart.id === 'p1-export_chart');
  return <div className="atlas-chart-grid">{charts.map(model => {
    if (imports && exports && model.id === exports.id) return null;
    if (imports && exports && model.id === imports.id) return <div className="atlas-chart-pair" key="trade">
      <ChartCard model={imports} /><ChartCard model={exports} />
    </div>;
    return <ChartCard key={model.id} model={model} />;
  })}</div>;
};

export default CountryCharts;
