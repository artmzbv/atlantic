import React from 'react';
import './Loading.css';

const Loading = () => (
  <div className="loading">
    <span className="loading__spinner" />
    <span className="loading__text">Загружаю данные…</span>
  </div>
);

export default Loading;
