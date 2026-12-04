"""Download public raw datasets for QuestionFlow. No paid API required."""
from pathlib import Path
import argparse, hashlib, json, urllib.request, time, zipfile

SOURCES = [
    ('SQuAD/train-v1.1.json', 'https://rajpurkar.github.io/SQuAD-explorer/dataset/train-v1.1.json', '3527663986b8295af4f7fcdff1ba1ff3f72d07d61a20f487cb238a6ef92fd955'),
    ('SQuAD/dev-v1.1.json', 'https://rajpurkar.github.io/SQuAD-explorer/dataset/dev-v1.1.json', '95aa6a52d5d6a735563366753ca50492a658031da74f301ac5238b03966972c9'),
    ('SciQ/SciQ.zip', 'https://s3-us-west-2.amazonaws.com/ai2-website/data/SciQ.zip', '7f3312f6ac6b09970b32942d106a8c44ec0dad46a0369f17d635aff8e348a87c'),
    ('TREC/train_5500.label', 'https://cogcomp.seas.upenn.edu/Data/QA/QC/train_5500.label', '9e4c8bdcaffb96ed61041bd64b564183d52793a8e91d84fc3a8646885f466ec3'),
    ('TREC/TREC_10.label', 'https://cogcomp.seas.upenn.edu/Data/QA/QC/TREC_10.label', '033f22c028c2bbba9ca682f68ffe204dc1aa6e1cf35dd6207f2d4ca67f0d0e8e'),
]

def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1024*1024), b''):
            h.update(chunk)
    return h.hexdigest()

def download_all(root):
    root = Path(root); root.mkdir(parents=True, exist_ok=True)
    report = []
    for name, url, sha in SOURCES:
        path = root / 'raw_datasets' / name
        path.parent.mkdir(parents=True, exist_ok=True)
        temp = path.with_name(path.name + '.part')
        item = dict(file=name, source=url, expected_sha256=sha)
        try:
            if not path.exists() or digest(path) != sha:
                for attempt in range(3):
                    try:
                        req = urllib.request.Request(url, headers={'User-Agent':'QuestionFlow dataset downloader/1.0'})
                        with urllib.request.urlopen(req, timeout=60) as response, temp.open('wb') as f:
                            for chunk in iter(lambda: response.read(1024*1024), b''):
                                f.write(chunk)
                        if digest(temp) != sha:
                            raise ValueError('SHA-256 mismatch; file not accepted')
                        temp.replace(path)
                        break
                    except Exception:
                        temp.unlink(missing_ok=True)
                        if attempt == 2: raise
                        time.sleep(2**attempt)
            item.update(status='verified', bytes=path.stat().st_size)
            print('OK:', path)
        except Exception as exc:
            item.update(status='failed', error=str(exc)); print('FAILED:', name, exc)
        report.append(item)
    (root/'download_report.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(f"Verified {sum(x['status']=='verified' for x in report)}/{len(report)} files")
    return report

if __name__ == '__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--output', default=str(Path(__file__).resolve().parent / 'data'))
    args=parser.parse_args()
    report=download_all(args.output)
    raise SystemExit(0 if all(x['status']=='verified' for x in report) else 1)
