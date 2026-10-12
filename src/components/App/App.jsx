import React, { useState } from 'react';
import Header from '../Header/Header';
import Sheet from '../Sheet/Sheet';
import Editor from '../Editor/Editor';
import SlidePicker from '../Slide/SlidePicker';
import { useSheet } from '../../contexts/SheetContext';
import './App.css';

// Режим задаётся адресом: ?view=slide открывает формат слайда, всё
// остальное — обычный дашборд. Роутер ради одного экрана не нужен.
const startView = () => (new URLSearchParams(window.location.search)
  .get('view') === 'slide' ? 'slide' : 'sheet');

const App = () => {
  const { page, country, isEditing } = useSheet();
  const [view, setView] = useState(startView);

  return (
    <div className="app">
      <Header view={view} setView={setView} />
      <main className="app__content">
        {/* Без своего контента показывается каркас листа: рубрики и пустые
            блоки. Чужие тексты и цифры не подставляются. */}
        {!country.hasContent && (
          <p className="app__notice">
            У страны «{country.name}» контент ещё не заполнен — показан каркас листа.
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
      </main>
    </div>
  );
};

export default App;
