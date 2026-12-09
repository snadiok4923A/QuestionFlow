# Evaluation report — 2026-12-09

All numbers below were measured on this PC. Nothing is estimated.

## 1. Why scoring failed

`audit_pdf.py score` read `review.csv`, the empty template written by the OCR
audit. The manual review lives in `review_labeled.csv` (589 rows, 542 usable).
The scoring command now finds a file that has labels, maps the old labels to the
new role taxonomy and stops with a clear message if one class is missing.
Both CSVs were backed up before any change:

- `data/pdf_audit/backup_2026-12-09/`
- `data/pdf_audit/backups/`

## 2. Baseline on real PDF lines

`python audit_pdf.py score` — 542 manually reviewed lines, 5 documents.

| Class | Precision | Recall | F1 | Support |
| --- | --- | --- | --- | --- |
| Non-question | 0.60 | 0.93 | 0.73 | 314 |
| Question | 0.61 | 0.16 | 0.25 | 228 |
| Accuracy | | | 0.60 | 542 |

The public-dataset score (98%) did not transfer. The baseline misses 84% of
real question lines.

## 3. OCR audit

New engine: flat-field correction, ink crop, skew search, upscale, median and
unsharp filters, TSV parsed by level, multi-PSM fallback, column ordering,
watermark filtering.

| Measure | Before | After |
| --- | --- | --- |
| Lines from 25 sampled pages | 589 | 799 |
| Pages with no text | 3 | 2 |
| Raw TSV text in output | yes (page 2, Cloud) | none |
| Sample PDFs | 5 | 5 |

Pages still empty: `Cloud Computing Organizer.pdf` p95 and
`project management.pdf` p128. Both are near-blank pages; they are listed in
`coverage.json` with their ink ratio, not deleted.

The five PDFs are low-resolution scans (embedded images about 533x741 px for a
full page, roughly 64 DPI at A4). OCR text on those pages is noisy. This caps
every score that follows. Page 3 of *Soft Skills* returned 0 lines before and
45 lines now (mean confidence 52, flagged for review).

## 4. Document-aware model

Training data: 375 lines from the 5 PDFs, carrying the manual labels. 424 new
OCR lines have no reviewed label yet and are excluded.

Evaluation: leave-one-document-out (5 folds). Each fold trains on four PDFs and
tests on the fifth. Every number below is out-of-fold.

| Metric | Baseline | Document model |
| --- | --- | --- |
| Question precision | 0.708 | 0.885 |
| Question recall | 0.187 | 0.764 |
| Question F1 | 0.296 | 0.820 |
| Accuracy (all roles) | 0.568 | 0.837 |

Per role (out-of-fold):

| Role | Precision | Recall | F1 | Support |
| --- | --- | --- | --- | --- |
| QUESTION_START | 0.89 | 0.90 | 0.90 | 71 |
| MCQ_OPTION | 0.64 | 0.77 | 0.70 | 39 |
| QUESTION_CONTINUATION | 0.53 | 0.29 | 0.38 | 72 |
| ANSWER | 0.63 | 0.79 | 0.70 | 120 |
| HEADER | 0.56 | 0.70 | 0.62 | 33 |
| OTHER | 0.21 | 0.15 | 0.17 | 27 |
| INDEX | 0.00 | 0.00 | 0.00 | 13 |

`INDEX` appears in one document only, so the fold that tests it has no INDEX
example to learn from. `FOOTER`, `SUB_QUESTION` and `INSTRUCTION` have no
reviewed examples yet.

## 5. Complete question extraction

Blocks built from out-of-fold roles, then cleaned by document rules.
Gold blocks come from the manual labels.

| Measure | Value |
| --- | --- |
| Gold question blocks | 74 |
| Predicted blocks | 79 |
| Start precision | 0.798 |
| Start recall | 0.851 |
| Start F1 | 0.824 |
| Complete text accuracy | 0.784 |
| Merged blocks | 0 |
| Split blocks | 1 |
| Start F1 without clean-up rules | 0.810 |

Per document:

| Document | Gold | Start matches | Complete text |
| --- | --- | --- | --- |
| CLOUD-COMPUTING_QB&AB | 42 | 42 | 40 |
| project management | 17 | 12 | 11 |
| Cloud Computing Organizer | 10 | 8 | 6 |
| Soft Skills | 3 | 1 | 1 |
| Ctber Security | 2 | 0 | 0 |

Error samples: `data/pdf_audit/extraction/extraction_errors.csv`.
Line-level predictions: `data/pdf_audit/doc_predictions.csv`.

## 6. Browser integration

The trained model is exported as a 12 kB weights file and runs in TypeScript.
No ONNX runtime is used: the model is a dense logistic regression, so a
hand-written dot product is smaller, faster and fully offline.

- `src/lib/docmodel/features.ts` — feature port, checked against Python on 120
  lines (59 features each) by `features.test.ts`.
- `src/lib/docmodel/predict.ts` — softmax inference and the same clean-up rules.
- `src/lib/docmodel/extract.ts` — role prediction and block assembly.
- `src/lib/extract/smart.ts` — uses the model when every page has line boxes,
  otherwise the original rule-based extractor.

Measured in the browser with a two-page text-layer PDF: 6 of 6 questions
extracted, MCQ options kept, `Answer: (b)` and the answer prose removed, marks
preserved. Scanned pages still go through OCR and the rule-based extractor.

## 7. What is not proven

- Five documents and 375 labeled lines cannot prove general accuracy.
- The sample PDFs are low quality; a clean digital paper should score higher,
  but that has not been measured.
- Numbered answer paragraphs are handled by a rule plus model features, not by
  a large labeled set.
- The remaining 424 OCR lines need manual labels before the next training run.
