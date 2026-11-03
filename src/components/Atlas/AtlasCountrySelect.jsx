import React from 'react';
import AtlasSelect from './AtlasSelect';

const AtlasCountrySelect = ({ country, countries, onCountry }) => <AtlasSelect
  options={countries.map(item => ({ value: item.code, label: item.name }))}
  value={country.code} onChange={onCountry} label="Страна"
  className="atlas-country-nav__switch" triggerClassName="atlas-country-nav__select"
/>;

export default AtlasCountrySelect;
