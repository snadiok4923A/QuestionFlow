"""Train a CPU-only text classification baseline (not a PDF extractor)."""
import json
from pathlib import Path
import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import SGDClassifier
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.metrics import classification_report, confusion_matrix

ROOT = Path(__file__).resolve().parent
LABELS = ['NON_QUESTION', 'QUESTION']


def read_split(name):
    with (ROOT / 'data' / 'processed' / (name + '.jsonl')).open(encoding='utf-8') as f:
        rows = [json.loads(line) for line in f if line.strip()]
    return [r['text'] for r in rows], [r['label'] for r in rows]


def main():
    x, y = read_split('train')
    model = Pipeline([
        ('features', FeatureUnion([
            ('word', TfidfVectorizer(ngram_range=(1, 2), min_df=3, max_features=60000, dtype=np.float32)),
            ('char', TfidfVectorizer(analyzer='char', ngram_range=(3, 5), min_df=5, max_features=50000, dtype=np.float32)),
        ])),
        ('classifier', SGDClassifier(loss='log_loss', class_weight='balanced', random_state=42, max_iter=30, tol=1e-4)),
    ])
    print(f'Training on {len(x):,} samples (CPU)...', flush=True)
    model.fit(x, y)
    report = {'scope': 'Public weakly labeled text only; not real PDF extraction accuracy', 'train_count': len(x)}
    for split in ('validation', 'test'):
        xt, yt = read_split(split)
        pred = model.predict(xt)
        print(f'\n{split.upper()} ({len(xt):,} rows)')
        print(classification_report(yt, pred, labels=LABELS, digits=4, zero_division=0))
        report[split] = classification_report(yt, pred, labels=LABELS, output_dict=True, zero_division=0)
        report[split]['confusion_matrix'] = confusion_matrix(yt, pred, labels=LABELS).tolist()
    out = ROOT / 'models' / 'baseline_v1'
    out.mkdir(parents=True, exist_ok=True)
    joblib.dump(model, out / 'model.joblib', compress=3)
    (out / 'metrics.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(f'Saved model and metrics to {out}')


if __name__ == '__main__':
    main()
