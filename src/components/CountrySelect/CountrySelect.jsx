import React from 'react';
import './CountrySelect.css';

// Смена страны подставляет её контент в тот же макет листа.
// Страны разделены по наличию контента: у остальных лист пока шаблонный,
// и это видно сразу в списке, а не выясняется постфактум.
const CountrySelect = ({ value, countries, onChange }) => {
  const filled = countries.filter((country) => country.hasContent);
  const empty = countries.filter((country) => !country.hasContent);

  const option = (country) => (
    <option key={country.code} value={country.code}>
      {country.name}
    </option>
  );

  return (
    <label className="country-select">
      <span className="country-select__label">Страна</span>
      <select
        className="country-select__field"
        value={value}
        onChange={(evt) => onChange(evt.target.value)}
      >
        <optgroup label="Контент заполнен">{filled.map(option)}</optgroup>
        <optgroup label={`Только шаблон (${empty.length})`}>{empty.map(option)}</optgroup>
      </select>
    </label>
  );
};

export default CountrySelect;
