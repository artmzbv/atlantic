import React, { lazy, Suspense, useEffect, useState } from 'react';
import Header from '../Header/Header';
import Sheet from '../Sheet/Sheet';
import Editor from '../Editor/Editor';
import SlidePicker from '../Slide/SlidePicker';
import { useSheet } from '../../contexts/SheetContext';
import { navigateAtlas, readRoute, showRoute } from '../../utils/route';
import { adoptLegacyLink } from '../../utils/slideChoice';
import { ui } from '../../utils/lang';
import { PAGES } from '../../utils/constants/constants';
import './App.css';

const Atlas = lazy(() => import('../Atlas/Atlas'));

// Режим задаётся адресом: «#/slide/KEN» открывает слайд страны, без хэша —
// обычный дашборд (route.js). Роутер ради одного экрана не нужен. Выбор
// из старой длинной ссылки переносится в браузер до первой отрисовки.
const startView = () => {
  const route = readRoute();
  if (route.legacy) adoptLegacyLink(route.legacy);
  return route.view;
};

const App = () => {
  const {
    page, country, countryName, isEditing, setCountry, lang, printing,
  } = useSheet();
  const [view, setView] = useState(startView);
  const [atlasCountry, setAtlasCountry] = useState(() => readRoute().country);

  // адрес поправили руками или вернулись «назад» — экран идёт за ним
  useEffect(() => {
    const onHash = () => {
      const route = readRoute();
      setView(route.view);
      setAtlasCountry(route.view === 'atlas' ? route.country : null);
      if (route.country) setCountry(route.country);
    };
    onHash();
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [setCountry]);

  if (view === 'atlas') {
    return <Suspense fallback={<p role="status">Загрузка атласа…</p>}><Atlas countryCode={atlasCountry}
      onCountry={navigateAtlas}
      onBrief={(code) => { if (code) setCountry(code); setView('sheet'); showRoute('sheet', code); }}
    /></Suspense>;
  }

  return (
    <div className="app">
      <Header view={view} setView={(mode) => { if (mode === 'atlas') setAtlasCountry(null); setView(mode); }} />
      <main className={view === 'slide' ? 'app__content app__content_slide' : 'app__content'}>
        {/* Без своего контента показывается каркас листа: рубрики и пустые
            блоки. Чужие тексты и цифры не подставляются. */}
        {!country.hasContent && (
          <p className="app__notice">
            {ui(lang, 'empty', { name: countryName })}
          </p>
        )}

        {view === 'slide' ? <SlidePicker /> : (
          <div className={`app__work ${isEditing ? 'app__work_editing' : ''}`}>
            <div className="app__sheet">
              <Sheet page={page} />
            </div>
            {isEditing && <Editor />}
          </div>
        )}

        {/* для PDF: все листы дашборда в натуральную величину за краем
            экрана — их копии печатаются через exportPdf.js */}
        {printing && view !== 'slide' && (
          <div className="print-pages">
            {PAGES.map((item) => (
              <div className="print-page" key={item}>
                <Sheet page={item} />
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
};

export default App;
