"""Read the archived 24 repository graphs without extracting or executing code.

Python 3.9+ (standard library). Run
  python3 audit.py reproduction.zip > counts.csv
Print group totals and checks of the numbers in the essay to stderr.
A candidate edge is a matched name in the original graph, not a runtime trace.
"""
import argparse
import csv
import gzip
import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path, PurePosixPath
from statistics import mean
from zipfile import ZipFile

DIGEST = 'cdafefcd77c616817ebd594193da5d7b49563ab0f32a09548fa4e954723c29c2'


def flagged(name, rule):
    p = PurePosixPath(name.lower())
    folders = {'test', 'tests'}
    if rule == 'expanded':
        folders.add('testing')
    return bool(set(p.parts[:-1]) & folders)


def count_graph(g, rule):
    units = g['units']
    costs = Counter()
    for filename, _, _, n, *_ in units:
        costs[filename] += n
    assert sum(costs.values()) == g['stats']['tokens']
    removed = {p for p in costs if flagged(p, rule)}
    by_target = defaultdict(set)
    cross = removed_cross = called_from_removed = 0
    for i, j, *_ in g['edges']:
        src, dst = units[i][0], units[j][0]
        if src == dst:
            continue
        cross += 1
        removed_cross += int(src in removed or dst in removed)
        if dst not in removed:
            by_target[j].add(src)
            called_from_removed += int(src in removed)
    return dict(rule=rule, lang=g['lang'], repo=g['repo'], tag=g['tag'],
                files=len(costs), removed_files=len(removed),
                tokens=sum(costs.values()), removed_tokens=sum(costs[p] for p in removed),
                cross_calls=cross, removed_cross_calls=removed_cross,
                removed_to_retained=called_from_removed,
                retained_targets=len(by_target),
                lost_all_external_callers=sum(srcs <= removed for srcs in by_target.values()))


def report(rule, group, rows):
    cols = list(rows[0])[4:]
    totals = {k: sum(r[k] for r in rows) for k in cols}
    values = []
    for top, bottom in [('removed_tokens', 'tokens'), ('removed_cross_calls', 'cross_calls'),
                        ('lost_all_external_callers', 'retained_targets')]:
        micro = totals[top] / totals[bottom]
        macro = mean(r[top] / r[bottom] for r in rows if r[bottom])
        values.append(f'{totals[top]}/{totals[bottom]} ({micro:.2%}, project mean {macro:.2%})')
    # Baseline: independent file removal with equal expected token cost per repository.
    expected = sum(r['cross_calls'] * (1 - (1 - r['removed_tokens']/r['tokens'])**2)
                   for r in rows) / totals['cross_calls']
    print(rule, group, *values, 'removed→retained', totals['removed_to_retained'],
          f'independent baseline {expected:.2%}', file=sys.stderr)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    args = parser.parse_args()
    if hashlib.sha256(args.archive.read_bytes()).hexdigest() != DIGEST:
        raise SystemExit('Expected the archive referenced by the 2026-12-29 essay.')
    data = []
    with ZipFile(args.archive) as z:
        names = sorted(n for n in z.namelist() if n.startswith('graphs/') and n.endswith('.json.gz'))
        assert len(names) == 24
        for name in names:
            graph = json.loads(gzip.decompress(z.read(name)))
            for mode in ['directory', 'expanded']:
                data.append(count_graph(graph, mode))
    writer = csv.DictWriter(sys.stdout, fieldnames=list(data[0]), lineterminator='\n')
    writer.writeheader()
    writer.writerows(data)
    for mode in ['directory', 'expanded']:
        for group in ['py', 'java', 'cpp', 'all']:
            report(mode, group, [r for r in data if r['rule'] == mode and group in ('all', r['lang'])])
    # Table 3, Qwen2.5-Coder technical report v2. Keep the printed average separate.
    for label, scores, printed in [
        ('100/0/0', [49.8, 40.3, 10.3, 23.8, 42.8, 35.9, 58.3], 31.3),
        ('85/15/5 (table)', [43.3, 36.2, 26.1, 52.5, 56.8, 57.1, 70.0], 48.9),
        ('70/20/10', [48.3, 38.3, 33.2, 64.5, 62.9, 64.0, 73.5], 55.0),
    ]:
        print(label, 'printed', printed, 'mean of seven columns', round(mean(scores), 1),
              'mean of two coding columns', round(mean(scores[:2]), 2), file=sys.stderr)


if __name__ == '__main__':
    main()
