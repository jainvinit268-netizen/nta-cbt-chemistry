# NTA CBT Simulator — JEE Main Chemistry

NTA/JEE Main-style Computer Based Test website built from the supplied 50-page PDF
(`Some Basic Concepts of Chemistry`, BLB6410411 / BLB6420411).

**Live:** https://jainvinit268-netizen.github.io/nta-cbt-chemistry/

## What is included
- **50 OCR-verified questions**: 25 Single Correct (MCQ) + 25 Numerical Value (Integer), in PDF order.
- **Exact options and answers** checked against each original PDF slide (including green answer highlight).
- **Chemical structures** for Q40 (thyroxine) and Q41 (antiviral compound P) extracted and converted to clean black-on-white images (`assets/`).
- **NTA CBT interface**: top bar with candidate name & timer, subject tab, question palette with the five official status colours (Green = Answered, Red = Not Answered, Grey = Not Visited, Purple = Marked for Review, Purple + tick = Answered & Marked for Review), `Save & Next`, `Clear Response`, `Mark for Review & Next`, `Previous`, `Instructions`, `Question Paper`, and `Submit`.
- **Test Mode**: real exam behaviour, +4 / −1 (MCQ only), +4 / 0 (numerical), auto-submit at 00:00:00, solutions revealed after submit.
- **Practice Mode**: immediate answer check + detailed step-by-step solution for every question.
- **Custom Timer**: presets 15/30/45/60/90/180 min or custom hours/minutes/seconds, plus untimed option.
- **Detailed Analysis**: score, accuracy, attempted/correct/incorrect/unattempted, MCQ vs Numerical breakdown, per-question time, filters, source exam line and full solutions. Print / Save PDF supported.
- **Keyboard shortcuts**: `1`–`4` select option, `Enter` Save & Next, `M` Mark for Review & Next, `C` Clear Response, `←`/`→` navigate.
- **Auto-resume**: session state is saved in `localStorage`.

## Run locally
```bash
cd nta-cbt
python3 -m http.server 8080
# open http://127.0.0.1:8080/
```

## Files
- `index.html` — UI screens and modals
- `styles.css` — NTA CBT styling + responsive/print CSS
- `questions.js` — complete OCR-verified question bank with source metadata, answers and solutions
- `app.js` — timer, palette state machine, scoring and analysis
- `assets/` — extracted structure diagrams for Q40 and Q41

No build step, no external dependencies, works offline after loading.
