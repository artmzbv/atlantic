import React, { useMemo } from 'react';
import { countryMetric, metricFor, sortedCountries } from '../../utils/atlasData';
import { atlasHref } from '../../utils/route';

const AtlasRanking = ({ countries, metric }) => {
  const definition = metricFor(metric);
  const ranked = useMemo(() => sortedCountries(countries, metric), [countries, metric]);
  return <aside className="atlas-ranking" aria-labelledby="atlas-ranking-heading">
    <h2 className="atlas-ranking__mobile-title">Страны</h2>
    <p className="atlas-ranking__metric" title={`${definition.label}, ${definition.unit}`}>{metric === 'growth' ? 'Рост' : definition.short}, {definition.unit}</p>
    {ranked.length ? <div className="atlas-ranking__scroll"><table className="atlas-ranking__table">
      <caption className="atlas-sr-only">Страны по показателю: {definition.label}</caption>
      <colgroup><col style={{ width: 20 }} /><col /><col style={{ width: 64 }} /></colgroup>
      <thead><tr><th scope="col"><span className="atlas-sr-only">Место</span></th><th scope="col">Страна</th><th scope="col">Значение</th></tr></thead>
      <tbody>{ranked.map((country, index) => <tr className="atlas-ranking__row" key={country.code}>
        <td className="atlas-ranking__position">{index + 1}</td>
        <th scope="row" className="atlas-ranking__country"><a href={atlasHref(country.code)} title={country.name}>{country.name}</a></th>
        <td className="atlas-ranking__value">{countryMetric(country, metric).display}</td>
      </tr>)}</tbody>
    </table></div> : <p className="atlas-ranking__empty">Нет данных</p>}
  </aside>;
};

export default AtlasRanking;
