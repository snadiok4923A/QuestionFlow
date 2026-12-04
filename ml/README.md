# QuestionFlow local ML — stage 1

Run these commands in PowerShell from the QuestionFlow repository root:
```powershell
python --version
python .\ml\download_datasets.py
```

Python 3.9+ recommended. No pip packages, API key or Colab needed.
The downloader writes to `ml/data/raw_datasets/` by default and checks published SHA-256 checksums. It retries failed downloads and skips already verified files. See `ml/data/download_report.json` for results. All five files should report verified; otherwise inspect the error and rerun. An initial internet connection is required.

## Sources
- [SQuAD 1.1](https://rajpurkar.github.io/SQuAD-explorer/) — training and dev JSON, questions and reading passages. CC BY-SA 4.0.
- [SciQ](https://huggingface.co/datasets/allenai/sciq) — science questions and supporting text. Check noncommercial restrictions.
- [TREC](https://huggingface.co/datasets/CogComp/trec) — questions and question-type labels; verify rights before redistribution/commercial use.

Raw data is intentionally ignored by Git, as are model weights and the local Python virtual environment. The source datasets are not yet a labeled document-block dataset. In particular, identical question text in an index and a question section requires page layout/context to distinguish. Add manually reviewed examples from permitted real exam PDFs (question starts, continuations, answers, instructions, cover pages, indexes and OCR errors). Split by original document/source, not random individual blocks, to avoid leakage.

Next stage: prepare and review labeled blocks, train a lightweight CPU baseline, evaluate question-level precision and recall on held-out PDFs, then consider DistilBERT and integrate only if validated. No model has been trained or integrated by this change. The existing React app and extension remain unchanged.
