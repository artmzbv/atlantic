import React from 'react';
import Header from '../Header/Header';
import Sheet from '../Sheet/Sheet';
import Editor from '../Editor/Editor';
import { useSheet } from '../../contexts/SheetContext';
import './App.css';

const App = () => {
  const { page, country, isEditing } = useSheet();

  return (
    <div className="app">
      <Header />
      <main className="app__content">
        {/* Без своего контента показывается каркас листа: рубрики и пустые
            блоки. Чужие тексты и цифры не подставляются. */}
        {!country.hasContent && (
          <p className="app__notice">
            У страны «{country.name}» контент ещё не заполнен — показан каркас листа.
          </p>
        )}

        <div className={`app__work ${isEditing ? 'app__work_editing' : ''}`}>
          <div className="app__sheet">
            <Sheet page={page} />
          </div>
          {isEditing && <Editor />}
        </div>
      </main>
    </div>
  );
};

export default App;
