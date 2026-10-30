# Цвета текста TRIM

Проверены 30.10.2026 по исходному CSS https://www.trimcenter.ru/_astro/Layout.C85t5OJt.css.
Прямой запрос из среды разработки завершался тайм-аутом; HTML и CSS получены
через публичный прокси Google Translate для www.trimcenter.ru. Копии для проверки
сохранены в tmp/trim-text-reference/.

В исходнике `body` использует `color: var(--color-text)`, а `--color-text`
ссылается на `--color-background-blue: #102039`. Токен `--color-main-black: #222222`
тоже существует, но не является основным цветом текста страницы.

В Атласе используются локальные БЭМ-токены:

- `--atlas-text: #102039` — основной текст, активная навигация.
- `--atlas-text-secondary: rgba(16, 32, 57, .7)` — второстепенный текст.
  В TRIM это `--color-blue-70`: навигация, подписи дат и описания карточек
  (`NewsCard.B21E0tPz.css`, `ProjectCard.CuYTs7Yy.css`).
- `--atlas-text-placeholder: rgba(16, 32, 57, .48)` — плейсхолдер поиска;
  соответствует `.Search__input::placeholder` и `--color-blue-48`.

Это перенос проверенных цветов текста. Полная типографика, шрифты и все
компоненты TRIM этим изменением не переносились.
