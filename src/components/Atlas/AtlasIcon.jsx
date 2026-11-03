import React from 'react';

const paths = {
  arrow: 'M5 12h14m-5-5 5 5-5 5',
  chevron: 'm6 9 6 6 6-6',
  chart: 'M4 3v17h17M8 15v-4m5 4V6m5 9V9',
  table: 'M3 4h18v16H3zM3 9h18M3 14h18M9 4v16',
  search: 'm21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  compare: 'M7 3v18M17 3v18M3 7h8M13 17h8',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 12h18M12 3c5 5 5 13 0 18-5-5-5-13 0-18',
  layers: 'm12 3 10 5-10 5L2 8 12 3zm-10 9 10 5 10-5M2 16l10 5 10-5',
  close: 'm6 6 12 12M6 18 18 6',
  external: 'M14 3h7v7m0-7L10 14M10 3H3v18h18v-7',
};

const AtlasIcon = ({ name = 'arrow', size = 20 }) => (
  <svg className="atlas-icon" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name] || paths.arrow} />
  </svg>
);

export default AtlasIcon;
