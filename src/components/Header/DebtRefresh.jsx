import React, { useEffect, useRef, useState } from 'react';
import './DebtRefresh.css';

const endpoint = '/__debt-refresh';
const formatPercent = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const percent = (value) => Number.isFinite(value) ? formatPercent.format(value) : 'нет данных';
const stateLabels = { idle: '', running: 'Идёт загрузка…', success: 'Данные обновлены', error: 'Не удалось обновить данные' };
const pollError = 'Не удалось получить состояние загрузки. Проверьте соединение с локальным сервером.';

async function readStatus(method, signal) {
  const response = await fetch(endpoint, {
    method, signal, cache: 'no-store', headers: { Accept: 'application/json', 'X-Debt-Refresh': '1' },
  });
  const payload = await response.json();
  if (!Object.prototype.hasOwnProperty.call(stateLabels, payload?.state)) {
    throw new Error(typeof payload?.message === 'string' ? payload.message : 'Сервис обновления недоступен.');
  }
  if (!response.ok && !(response.status === 409 && payload.state === 'running') && payload.state !== 'error') {
    throw new Error(payload.message || 'Сервис обновления недоступен.');
  }
  return payload;
}

export default function DebtRefresh({ onSnapshot }) {
  const [status, setStatus] = useState(null);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const submission = useRef(null);
  const available = status !== null;

  useEffect(() => () => submission.current?.abort(), []);
  useEffect(() => {
    if (posting || !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)
        || !['http:', 'https:'].includes(window.location.protocol)) return undefined;
    const controller = new AbortController();
    let timer;
    async function poll() {
      try {
        const data = await readStatus('GET', controller.signal);
        if (controller.signal.aborted) return;
        setStatus(data);
        onSnapshot?.(data);
        setError(previous => previous === pollError ? '' : previous);
        timer = window.setTimeout(poll, data.state === 'running' ? 2000 : 60000);
      } catch {
        if (controller.signal.aborted || !available) return;
        setError(pollError);
        timer = window.setTimeout(poll, 5000);
      }
    }
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [posting, available, onSnapshot]);

  async function refresh() {
    if (submission.current || status?.state === 'running') return;
    const controller = new AbortController();
    submission.current = controller;
    setPosting(true);
    setError('');
    setExpanded(true);
    try {
      const data = await readStatus('POST', controller.signal);
      if (!controller.signal.aborted) {
        setStatus(data);
        onSnapshot?.(data);
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof SyntaxError || cause instanceof TypeError
        ? 'Не удалось подтвердить запуск. Проверьте соединение с локальным сервером.' : cause.message);
    } finally {
      submission.current = null;
      if (!controller.signal.aborted) setPosting(false);
    }
  }

  if (!status) return null;
  const busy = posting || status.state === 'running';
  const rows = Array.isArray(status.rows) ? status.rows : [];
  const updated = status.updatedAt ? new Date(status.updatedAt) : null;
  return (
    <section className="debt-refresh" aria-label="Внешний долг">
      <div className="debt-refresh__actions">
        <button type="button" className="header__page" onClick={refresh} disabled={busy}>Обновить внешний долг</button>
        {status.hasFile && <a href={endpoint + '/file'} download>Скачать Excel</a>}
        {rows.length > 0 && <button type="button" className="debt-refresh__toggle"
          aria-expanded={expanded} aria-controls="debt-refresh-table" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Скрыть данные' : 'Показать данные'}
        </button>}
        <span role="status">{busy && <progress aria-label="Загрузка внешнего долга" />}
          {error || (posting ? 'Запускаем загрузку…' : status.message || stateLabels[status.state])}
        </span>
      </div>
      {expanded && rows.length > 0 && <div className="debt-refresh__data" id="debt-refresh-table">
        <table>
          <caption>Внешний долг, % ВВП · стран и территорий: {rows.length}{updated && Number.isFinite(updated.getTime()) &&
            ' · Excel обновлён ' + updated.toLocaleString('ru-RU')}</caption>
          <thead><tr><th scope="col">Страна</th><th scope="col">Год</th>
            <th scope="col">Государственный и гарантированный долг (PPG)</th>
            <th scope="col">Долг сектора госуправления</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.code}><th scope="row">{row.name || row.code}</th>
            <td>{row.year ?? 'нет данных'}</td><td>{percent(row.ppgPct)}</td><td>{percent(row.ggPct)}</td></tr>)}</tbody>
        </table>
      </div>}
    </section>
  );
}
