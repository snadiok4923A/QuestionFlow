# QuestionFlow local ML

Everything here runs on your own Windows PC. No Colab, no paid API, no cloud
document processing. The only network use is the first dataset download.

Python 3.14 is installed in `ml/.venv`. PyTorch has no wheel for 3.14, so the
model is a scikit-learn logistic regression over document features. It trains
on CPU in seconds and runs in the browser from a 12 kB weights file.

## Pipeline

```
PDF -> text layer or OCR -> line roles -> question blocks -> clean list
```

| Step | File | Output |
| --- | --- | --- |
| Download datasets | `download_datasets.py` | `data/raw_datasets/` |
| Weak text labels | `prepare_dataset.py` | `data/processed/*.jsonl` |
| Baseline text model | `train_baseline.py` | `models/baseline_v1/` |
| OCR + line audit | `audit_pdf_ocr.py` | `data/pdf_audit/review.csv` |
| Carry manual labels | `build_doc_dataset.py` | `data/pdf_audit/review_fine.csv` |
| Document model | `train_doc_model.py` | `models/doc_v1/` |
| Block scoring | `extract_questions.py score` | `data/pdf_audit/extraction/` |
| Single PDF | `extract_questions.py extract` | JSON or console |
| Browser parity | `export_parity.py` | `src/lib/docmodel/parity.json` |

## Commands (PowerShell, from the repository root)

```powershell
# 1. Score the manually reviewed lines with the old baseline
.\ml\.venv\Scripts\python.exe .\ml\audit_pdf.py score

# 2. Re-run OCR on the sample PDFs (5 pages each; 0 = every page)
.\ml\.venv\Scripts\python.exe .\ml\audit_pdf_ocr.py --pages-per-pdf 5

# 3. Carry reviewed labels onto the new OCR rows
.\ml\.venv\Scripts\python.exe .\ml\build_doc_dataset.py

# 4. Train and evaluate the document model (leave-one-document-out)
.\ml\.venv\Scripts\python.exe .\ml\train_doc_model.py

# 5. Score complete question blocks
.\ml\.venv\Scripts\python.exe .\ml\extract_questions.py score

# 6. Extract questions from one PDF
.\ml\.venv\Scripts\python.exe .\ml\extract_questions.py extract ".\ml\data\pdf_samples\CLOUD-COMPUTING_QB&AB_DSZ_.pdf" --pages 2,3

# 7. Refresh the browser parity fixture after any feature change
.\ml\.venv\Scripts\python.exe .\ml\export_parity.py
```

## Labels

`data/pdf_audit/review_labeled.csv` holds the manual review and is never
rewritten. `review.csv` is the empty template for new OCR rows.
`review_fine.csv` is the training file: labels carried from the manual file,
plus new rows that still need a label.

Roles: `QUESTION_START`, `QUESTION_CONTINUATION`, `MCQ_OPTION`, `SUB_QUESTION`,
`INSTRUCTION`, `ANSWER`, `HEADER`, `FOOTER`, `INDEX`, `OTHER`.
`MIXED` and blank rows are excluded from scoring.

Carried labels are marked `manual`, `manual+merge` (one reviewed line split by
OCR into two) or `manual+rule` (a clear rule split `Q_CONT` into `MCQ_OPTION`
or `SUB_QUESTION`). No label is invented for an unmatched line.

## OCR

`ocr_engine.py` does flat-field correction, border crop, skew search, upscale,
median filter and unsharp mask. It reads Tesseract TSV by level, so TSV fields
never reach the text. It tries several page-segmentation modes and keeps the
best score, orders two-column pages left then right, drops watermark-sized
low-confidence words, and keeps per-line confidence.

Pages that still produce no text are listed in `coverage.json`. They are never
silently dropped.

## Measured results

See `REPORT.md` for the full numbers, per-document breakdown and error samples.
Short version, leave-one-document-out on 375 reviewed lines from 5 PDFs:

| Metric | Baseline | Document model |
| --- | --- | --- |
| Question precision | 0.63 | 0.89 |
| Question recall | 0.19 | 0.76 |
| Question F1 | 0.30 | 0.82 |
| Complete block accuracy | not measured | 0.78 |

These are small-sample numbers. Five documents cannot prove general accuracy.

## Limits

- The five sample PDFs are low-resolution scans (about 64 DPI native). OCR text
  is noisy and caps every downstream score.
- `INDEX`, `FOOTER`, `SUB_QUESTION` and `INSTRUCTION` have few or no reviewed
  examples, so the model cannot learn them reliably yet.
- The browser model needs a PDF text layer. Scanned pages fall back to the
  existing rule extractor.
- Datasets, PDFs, the virtual environment and model binaries are ignored by Git.
