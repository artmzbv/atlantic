import React, { useEffect, useState } from 'react';
import Header from '../Header/Header';
import Sheet from '../Sheet/Sheet';
import Editor from '../Editor/Editor';
import SlidePicker from '../Slide/SlidePicker';
import { useSheet } from '../../contexts/SheetContext';
import { readRoute } from '../../utils/route';
import { adoptLegacyLink } from '../../utils/slideChoice';
import { ui } from '../../utils/lang';
import { PAGES } from '../../utils/constants/constants';
import './App.css';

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
    page, country, countryName, isEditing, setCountry, lang, printing, setPrinting,
  } = useSheet();
  const [view, setView] = useState(startView);

  // адрес поправили руками или вернулись «назад» — экран идёт за ним
  useEffect(() => {
    const onHash = () => {
      const route = readRoute();
      setView(route.view);
      if (route.country) setCountry(route.country);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [setCountry]);

  // PDF через печать браузера: страница — лист A3 дашборда или слайд 16:9
  // в натуральную величину. Печать вызывается, когда листы нарисованы и
  // картинки (карты) загружены; после неё экран возвращается как был.
  useEffect(() => {
    if (!printing) return undefined;
    let alive = true;
    const size = document.createElement('style');
    size.textContent = view === 'slide'
      ? '@page { size: 338.67mm 190.5mm; margin: 0; }'
      : '@page { size: 297mm 420mm; margin: 0; }';
    document.head.appendChild(size);
    const run = async () => {
      await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(resolve)); });
      await Promise.all(Array.from(document.images)
        .filter((image) => !image.complete)
        .map((image) => new Promise((resolve) => {
          image.addEventListener('load', resolve, { once: true });
          image.addEventListener('error', resolve, { once: true });
        })));
      if (!alive) return;
      window.print();
      setPrinting(false);
    };
    run();
    return () => {
      alive = false;
      size.remove();
    };
  }, [printing, view, setPrinting]);

  return (
    <div className={`app ${printing ? `app_printing app_printing_${view}` : ''}`}>
      <Header view={view} setView={setView} />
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

        {/* для печати: все листы дашборда по странице на лист */}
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
