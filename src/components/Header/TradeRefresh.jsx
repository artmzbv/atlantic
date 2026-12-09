import React, { useEffect, useRef, useState } from 'react';
import { SearchableSelect } from '../CountrySelect/CountrySelect';
import './TradeRefresh.css';

const endpoint = '/__trade-refresh';
const localServer = () => typeof window !== 'undefined' && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
const active = ['running','waiting','stopping','finishing'];
const scopes = [
  { key: 'current', label: 'Текущая страна' },
  { key: 'all', label: 'Все страны' },
];
const indicators = [
  { code: 'world', name: 'Общая торговля (ЕС-27 вместе)' },
  { code: 'russia', name: 'Торговля с Россией' },
  { code: 'both', name: 'Общая торговля и торговля с Россией' },
  { code: 'debt', name: 'Внешний долг' },
  { code: 'fdi', name: 'ПИИ по странам-инвесторам' },
];
const withReset = [...indicators, { code: '', name: 'Снять выбор' }];
const moscow = new Intl.DateTimeFormat('ru-RU', {timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',
  hour:'2-digit',minute:'2-digit',second:'2-digit'});
async function request(path, options) {
  const response = await fetch(endpoint + path, { cache: 'no-store', ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'Ошибка при обновлении торговли.');
  return data;
}

export default function RefreshPanel({ country, countries, onRows, debt, fdi }) {
  const [choices, setChoices] = useState({current: '', all: ''});
  const [snapshot, setStatus] = useState(null);
  const [error, setError] = useState('');
  const [posting, setPosting] = useState(false);
  const [cycle, setCycle] = useState(0);
  const version = useRef(null);
  const sending = useRef(false);
  useEffect(() => {
    if (!localServer() || posting) return undefined;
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
        delay = active.includes(info.state) ? 1000 : 10000;
      } catch (cause) {
        if (!signal.aborted) setError(cause.message);
      } finally {
        if (!signal.aborted) timer = window.setTimeout(poll, delay);
      }
    }
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [cycle, posting, onRows]);

  async function submit(action) {
    if (sending.current) return;
    sending.current = true;
    setPosting(true);
    try {
      setStatus(await request(action, { method: 'POST', headers: { 'X-Trade-Refresh': '1' } }));
      setError('');
    } catch (cause) {
      setError(cause.message);
    } finally {
      sending.current = false;
      setPosting(false);
      setCycle(v => v + 1);
    }
  }
  if (!localServer()) return null;
  const status = snapshot || { state: 'connecting', country: null, message: 'Подключение к сервису торговли…' };
  const busy = active.includes(status.state);
  const savedName = countries.find(item => item.code === status.country)?.name || status.country;
  const paused = ['paused','error'].includes(status.state);
  const fdiPaused = ['paused','error'].includes(fdi.status?.state);
  const showTradeStatus = busy || paused || status.state === 'connecting' || error;
  const fdiMessage = fdi.error || ((fdiPaused || fdi.status?.state === 'running') ? fdi.status.message : '');
  // В журнале предыдущих запусков мог сохраниться исходный текст исключения Excel.
  const statusMessage = status.state === 'error' && /unable to set the interactive property of the application class/i.test(status.message)
    ? 'Excel отклонил переключение режима ввода. Выгрузка остановилась. Её можно продолжить с сохранённого места.'
    : status.message;
  function canStart(indicator) {
    if (indicator === 'fdi') return Boolean(fdi.status) && !fdi.busy;
    if (indicator === 'debt') return Boolean(debt.status) && !debt.busy;
    return Boolean(indicator && snapshot) && !busy && !posting;
  }
  function start(scope) {
    const indicator = choices[scope];
    if (!canStart(indicator)) return;
    const code = scope === 'current' ? country.code : null;
    if (indicator === 'fdi') return fdi.refresh(code);
    if (indicator === 'debt') return debt.refresh(code);
    const query = new URLSearchParams({ mode: indicator });
    if (code) query.set('country', code);
    return submit('?' + query);
  }
  return <section className="trade-refresh" aria-label="Обновление данных">
    <div className="trade-refresh__filters">
      {scopes.map(({key, label}) => (
        <SearchableSelect key={key} className="trade-refresh__picker"
          rows={choices[key] ? withReset : indicators} value={choices[key]}
          placeholder={label} ariaLabel={label + ' · показатель для обновления'} searchLabel="Найти показатель"
          onChange={value => setChoices(previous => ({...previous, [key]: value}))}
          renderOption={row => <>
            <span aria-hidden="true" className={'country-select__check' + (row.code === choices[key] ? ' country-select__check_done' : '')}>
              {row.code === choices[key] ? '✓' : ''}
            </span>
            <span>{row.name}</span>
          </>}
        />
      ))}
    </div>
    <div className="trade-refresh__activity">
      <div className="trade-refresh__starts">
        {scopes.map(({key, label}) => (
          <button type="button" className="country-select__field trade-refresh__start" key={key}
            aria-label={'Обновить · ' + (key === 'current' ? country.name : label)}
            disabled={!canStart(choices[key])} onClick={() => start(key)}>
            {key === 'current' ? 'Обновить страну' : 'Обновить все страны'}
          </button>
        ))}
      </div>
      <div className="trade-refresh__actions">
        {busy && <button type="button" className="header__page" onClick={() => submit('/stop')}
              disabled={posting || ['stopping','finishing'].includes(status.state)}>Стоп</button>
        }
        {paused && <button type="button" className="header__page" onClick={() => submit('/resume')} disabled={posting}>
          {status.country ? 'Продолжить · ' + savedName : 'Продолжить по всем странам'}
        </button>}
        {status.hasFile && <a href={endpoint + '/file'} download>Скачать торговлю в Excel</a>}
      </div>
      <div className="trade-refresh__actions">
        {fdi.status?.state === 'running' && <button className="header__page" type="button"
          disabled={fdi.posting} onClick={() => fdi.refresh(null, '/stop')}>Остановить ПИИ</button>}
        {fdiPaused && fdi.status.pending?.map(key => <button key={key} type="button" className="header__page"
          disabled={fdi.busy} onClick={() => fdi.refresh(key === 'all' ? null : key, '/resume')}>
          Продолжить ПИИ · {key === 'all' ? 'все страны' : countries.find(item => item.code === key)?.name || key}
        </button>)}
      </div>
      {fdiMessage && <span role="status">{fdi.busy && <progress />}{fdiMessage}</span>}
      {showTradeStatus && <span role="status">{busy && <progress />}{error || statusMessage}
        {!error && status.state === 'waiting' && status.resumeAt
          ? ' · ' + moscow.format(status.resumeAt) + ' МСК. Загрузка продолжится автоматически.' : ''}
      </span>}
    </div>
  </section>;
}
