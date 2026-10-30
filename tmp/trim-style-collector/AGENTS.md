# Instructions for Codex

The user wants a new project styled like https://www.trimcenter.ru/. The goal is **to collect and reuse the site's actual visual style**, not to approximate it from memory.

1. Start by running `npm install`, `npx playwright install chromium`, and `npm run extract` in this directory. If Chromium is already installed, use it. If extraction is blocked, report the actual error instead of making up values.
2. Read `output/manifest.json` and ensure real CSS files were fetched, not merely placeholder files. If pages failed or CSS count is zero, address errors or explain limitations.
3. Read `output/DESIGN.md`, `output/tokens.json`, DOM element measurements in `output/pages/` and visual references in `output/screenshots/`.
4. Treat `output/styles/sheet-*.css` as the original source CSS, `output/entries/*.css` as route-specific imports, and `output/styles/trim-all.css` as an aggregate *inspection* file.
5. If implementing a new website/app, extract **reusable** colors, fonts, spacing, breakpoint behavior, buttons, headings, cards, navigation, tags, inputs, and footer styles into isolated components. Preserve true values and responsive behavior. Do not blindly attach all CSS to an unrelated DOM structure.
6. Never invent exact styles, brand colors, fonts, or claimed screenshots that were not measured. Clearly distinguish measured values from proposed custom adaptations.
7. Do not copy the original site's logos, editorial content or unlicensed fonts into a new unrelated project unless the user has the rights.
8. For a React/Next.js app, make an appropriate `src/styles/tokens.css` and `src/styles/components.css` based on the captured data, with consistent components and responsive styles.

The extractor can scan more pages via `node src/extract.mjs --max-pages=90 --screenshots=10`.
