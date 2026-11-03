import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './components/App/App';
import { SheetProvider } from './contexts/SheetContext';
import reportWebVitals from './reportWebVitals';
import './index.css';
import './components/Scrollbar/Scrollbar.css';

// Шрифты подключаются локально из src/vendor/fonts (см. README) —
// когда положишь woff, раскомментируй импорт и preload-линки.
// import './vendor/fonts/fonts.css';

const root = createRoot(document.getElementById('root'));

root.render(
  <React.StrictMode>
    <SheetProvider>
      <App />
    </SheetProvider>
  </React.StrictMode>
);

reportWebVitals();
