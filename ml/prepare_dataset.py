"""Build weakly labeled text samples from the verified public datasets.
No training, network requests, or PDF-layout labels are produced here.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import zipfile

ROOT = Path(__file__).resolve().parent / 'data'
SPLITS = ('train', 'validation', 'test')


def normalize(text):
    return ' '.join(text.split())


def group_split(group):
    bucket = int(hashlib.sha256(group.encode('utf-8')).hexdigest()[:8], 16) % 100
    return 'validation' if bucket < 10 else 'train'


def negative_sentences(text):
    # Weak labels: keep statements, avoid obvious questions in supporting text.
    for part in re.split(r'(?<=[.!?])\s+|\n+', text):
        part = normalize(part)
        if 4 <= len(part.split()) <= 100 and '?' not in part and not re.match(
            r'^(what|which|who|why|when|where|how|define|explain|describe|discuss|compare|list|calculate|write|identify|name|give|state|show)\b', part, re.I
        ):
            yield part


def read_rows(raw):
    def row(text, label, source, group, split, kind):
        return dict(text=normalize(text), label=label, source=source, group=group, split=split, kind=kind, supervision='weak')

    for file, official_split in [('train-v1.1.json', None), ('dev-v1.1.json', 'test')]:
        data = json.loads((raw / 'SQuAD' / file).read_text(encoding='utf-8'))
        for article in data['data']:
            group = 'squad:' + article['title']
            split = official_split or group_split(group)
            for para in article['paragraphs']:
                for qa in para['qas']:
                    yield row(qa['question'], 'QUESTION', 'SQuAD', group, split, 'question')
                for statement in negative_sentences(para['context']):
                    yield row(statement, 'NON_QUESTION', 'SQuAD', group, split, 'context')

    with zipfile.ZipFile(raw / 'SciQ' / 'SciQ.zip') as z:
        for split, names in [('train', {'train.json'}), ('validation', {'valid.json', 'validation.json', 'dev.json'}), ('test', {'test.json'})]:
            matches = [n for n in z.namelist() if PurePosixPath(n).name.lower() in names and '__MACOSX' not in n]
            if len(matches) != 1:
                raise ValueError(f'SciQ {split}: expected one JSON file, found {matches}')
            for i, item in enumerate(json.loads(z.read(matches[0]))):
                group = f'sciq:{split}:{i}'
                yield row(item['question'], 'QUESTION', 'SciQ', group, split, 'question')
                for statement in negative_sentences(item.get('support') or ''):
                    yield row(statement, 'NON_QUESTION', 'SciQ', group, split, 'context')

    for file, official_split in [('train_5500.label', None), ('TREC_10.label', 'test')]:
        data = (raw / 'TREC' / file).read_text(encoding='latin-1')
        for line in data.splitlines():
            _, sep, question = line.partition(' ')
            if not sep or not question.strip():
                continue
            group = 'trec:' + hashlib.sha256(normalize(question).casefold().encode()).hexdigest()
            yield row(question, 'QUESTION', 'TREC', group, official_split or group_split(group), 'question')


def prepare(root):
    grouped = defaultdict(list)
    for r in read_rows(root / 'raw_datasets'):
        if r['text']:
            grouped[r['text'].casefold()].append(r)
    # Discard conflicting labels. Keep identical normalized text in only one split;
    # prefer test over validation over train to avoid training on held-out examples.
    records = {s: [] for s in SPLITS}
    conflicts = duplicates = 0
    for items in grouped.values():
        if len({x['label'] for x in items}) != 1:
            conflicts += 1
            continue
        best = max(items, key=lambda r: SPLITS.index(r['split']))
        records[best['split']].append(best)
        duplicates += len(items) - 1
    for split, rows in records.items():
        if {r['label'] for r in rows} != {'QUESTION', 'NON_QUESTION'}:
            raise ValueError(f'{split}: expected both labels; inspect raw sources')
    out = root / 'processed'
    out.mkdir(parents=True, exist_ok=True)
    report = {'conflicting_texts_removed': conflicts, 'duplicate_rows_removed': duplicates, 'splits': {}, 'note': 'Weak text labels only; not PDF extraction accuracy.'}
    for split, rows in records.items():
        rows.sort(key=lambda r: (r['source'], r['group'], r['text']))
        with (out / f'{split}.jsonl').open('w', encoding='utf-8') as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + '\n')
        counts = dict(Counter(r['label'] for r in rows))
        report['splits'][split] = {'total': len(rows), 'labels': counts, 'sources': dict(Counter(r['source'] for r in rows))}
        print(f'{split}: {len(rows):,} samples | {counts}')
    (out / 'report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(f'Conflicts removed: {conflicts}; duplicate rows removed: {duplicates}')
    print(f'Saved to {out}')
    return report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, default=ROOT)
    args = parser.parse_args()
    prepare(args.data)
