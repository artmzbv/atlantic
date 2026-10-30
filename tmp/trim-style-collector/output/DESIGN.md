# TRIM Center — extracted design system

> Source: https://www.trimcenter.ru/
> Extraction: 2026-10-30T10:59:07.312Z | 0 pages | 0 original CSS files.
> These are measurements of the **real pages**. Any source code not loaded in the scanned pages cannot be captured.

## Base style measured on the homepage

- **Body font:** (not available)
- **Body font size:** (not available)
- **Body color:** (not available)
- **Body background:** (not available)
- **H1 font:** (not available)
- **H1 size / weight / line-height:** — / — / —

## Frequently used text colors

| Computed color | Count |
|---|---:|


## Frequently used backgrounds

| Computed color | Count |
|---|---:|


## Fonts

| Family | Count |
|---|---:|


## Type sizes

| Font size | Count |
|---|---:|


## Border radii

| Radius | Count |
|---|---:|


## Source files / usage

- **Original CSS:** `styles/*.css` — archived stylesheets, including CSS-referenced fonts/images under `assets/`.
- **Aggregate CSS:** `styles/trim-all.css` — for inspection; potential selector conflicts across separate routes.
- **Page-specific CSS:** `entries/*.css` — preserves discovered link order for each route.
- **Original CSS custom properties and measured tokens:** `trim-tokens.css`, `tokens.json`.
- **Actual styles per element:** `pages/*.json` (e.g. `h1`, `button`, `nav`, `a`, `article`).
- **Layout references:** `screenshots/*.png` (desktop 1440 and mobile 390 widths).
- **DOM class list:** `class-catalog.json`.
- **Extraction status and URLs:** `manifest.json`.

## Codex rules

1. Use values from `tokens.json` and actual examples in `pages/`, not guessed colors or fonts.
2. For the homepage inspect desktop/mobile screenshots and original styles first.
3. The original CSS is coupled to the source website's HTML class names and may not render a new app unchanged; adapt only the necessary selectors into your component styles.
4. Prefer a scoped design system for your own new markup; do not blindly load all original styles into unrelated React/Tailwind components.
5. Respect licensing/permission requirements for third-party fonts, logos and distinctive artwork.
