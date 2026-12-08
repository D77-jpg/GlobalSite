# Precision rendering pack (composition.pack = "precision")

Use `composition.pack = "precision"` for dark/warm-stone flagship industrial sites (heavy machinery, laser systems, commercial equipment, precision hardware), paired with `typography = "technical"`, `palette = "obsidian" | "graphite"`, and `radius = "sharp"`. Keep the same pack on every page of that direction.
For clean light-blue CNC / sheet-metal OEM quoting sites (RapidDirect / Protolabs style), omit `pack` and use base composition axes (`typography = "technical" | "geometric"`, `palette = "cobalt"`, `surface = "light"`, `radius = "subtle"`, `navigation = "capabilities"`, `heroLayout = "split"`).

## Two industrial archetypes (choose by buying journey)
- **Machinery & equipment** (`technical-selection` / `consultation`): `navigation = "catalogue" | "solutions"`. Primary hero CTA invites model discovery (`Browse Models`); secondary intent offers datasheet/quote.
- **Custom CNC / OEM fabrication** (`configured-sourcing`): `navigation = "capabilities"`, `heroLayout = "split"`. Primary hero CTA goes straight to quoting (`Get a Quote`); secondary intent points to capabilities.

## Page skeletons & content depth floors (<= 8 substantive blocks on home)
Aim for 500-800 useful words on home when confirmed facts allow (no filler padding). Alternate contrasting section tones (`light` / `dark` / `sage`); never repeat identical adjacent block types.
- **Home (Machinery)**:
  1. Promise hero (`image` block + 2-6 word headline + `inquiryHeading`, CTA above fold).
  2. `metrics` (3-4 confirmed figures; omit if none).
  3. `product-grid` or `category-grid` (>= 3 models/series when available, 2 key specs per card; use `features` if < 2 linked sub-pages).
  4. `comparison` (>= 3 model/series rows) + `features` (3 application scenarios with photos).
  5. `split` or `gallery` (core components, craft, or workshop proof).
  6. `case-study` (confirmed outcomes) and/or `certifications` (confirmed ISO/CE).
  7. Built-in Inquiry section (no duplicate closing `cta` to `#inquiry`).
- **Home (Custom OEM / CNC)**:
  1. Split capability hero (`image` block + 2-6 word headline + direct quote CTA).
  2. `metrics` (3-4 confirmed tolerances, lead times, MOQ, or delivery rate).
  3. `features` or `category-grid` (3-4 core processes with part/workshop photos).
  4. `comparison` (>= 3 rows comparing processes, alloys, tolerances, or finishes).
  5. `process` (4 steps: Submit Drawings -> DFM Review -> Machining & QC -> Export Packing).
  6. `customization` + `certifications` (confirmed only) + `faq` (4-5 direct 30-80 word answers on CAD, NDA, MOQ, lead time, QC).
  7. Built-in Inquiry section.
- **PDP / Capability**: Machinery uses `hero` -> `specs` (>= 5 rows) -> `features` -> `downloads` -> `inquiry`. Custom OEM uses `hero` -> `specs` -> `customization` -> `process` -> `faq` -> `inquiry`.

## Material degradation & brand mark discipline
- **Minimal SME / SOHO (2-5 photos, no certs/cases)**: `hero` -> `features` -> `comparison` -> `process` -> `faq` -> `inquiry`. Omit `metrics`, `certifications`, `case-study`, `downloads`.
- **Standard factory / Full brand**: layer confirmed `metrics`, `certifications`, `customization`, `case-study`, and `downloads`, staying <= 8 blocks.
- **Brand logo**: pair uploaded logo or style-matched geometric monogram mark (flat vector, 10% safe margin, crisp light/dark contrast; never 3D clip-art or fake certification seals).

## Anti-patterns banned
- No filler ("Welcome to...", "Leading manufacturer..."), no hero carousels, no autoplay video, no PDF-only hidden specs, no unverified certs/logos.
- Never prefix `process` step titles with numbers (`01.`, `02.`) and never put unreferenced numbers or number words in headings or meta descriptions.
