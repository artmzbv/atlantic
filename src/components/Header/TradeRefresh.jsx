import React, { useEffect, useRef, useState } from 'react';

const endpoint = '/__trade-refresh';
async function request(path, options) {
  const response = await fetch(endpoint + path, { cache: 'no-store', ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Ошибка при обновлении торговли.');
  return data;
}

export default function TradeRefresh({ onRows }) {
  const [mode, setMode] = useState('both');
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [posting, setPosting] = useState(false);
  const [cycle, setCycle] = useState(0);
  const version = useRef(null);
  const sending = useRef(false);
  useEffect(() => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname) || posting) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    async function poll() {
      let delay = 5000;
      try {
        const info = await request('', { signal });
        if (signal.aborted) return;
        setStatus(info);
        if (info.version !== version.current) {
          const snapshot = await request('/rows', { signal });
          if (signal.aborted) return;
          onRows(snapshot.rows);
          version.current = snapshot.version;
        }
        setError('');
        delay = info.state === 'running' ? 2000 : 60000;
      } catch (cause) {
        if (!signal.aborted) setError(cause.message);
      } finally {
        if (!signal.aborted) timer = window.setTimeout(poll, delay);
      }
    }
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [cycle, posting, onRows]);

  async function refresh() {
    if (sending.current || status?.state === 'running') return;
    sending.current = true;
    setPosting(true);
    try {
      setStatus(await request('?mode=' + mode, { method: 'POST', headers: { 'X-Trade-Refresh': '1' } }));
      setError('');
    } catch (cause) {
      setError(cause.message);
    } finally {
      sending.current = false;
      setPosting(false);
      setCycle(v => v + 1);
    }
  }
  if (!status) return null;
  const busy = posting || status.state === 'running';
  return <section className="debt-refresh" aria-label="Торговля UN Comtrade">
    <div className="debt-refresh__actions">
      <select aria-label="Вид торговли" value={mode} onChange={e => setMode(e.target.value)} disabled={busy}>
        <option value="both">Общая торговля и торговля с Россией</option>
        <option value="world">Общая торговля (ЕС-27 вместе)</option>
        <option value="russia">Торговля с Россией</option>
      </select>
      <button type="button" className="header__page" onClick={refresh} disabled={busy}>Обновить торговлю</button>
      {status.hasFile && <a href={endpoint + '/file'} download>Скачать торговлю в Excel</a>}
      <span role="status">{busy && <progress />}{error || status.message}</span>
    </div>
  </section>;
}
