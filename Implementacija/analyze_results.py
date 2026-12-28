"""Summarize measured C++ output and make figures for the report."""
from pathlib import Path
import csv
import json
import platform
import statistics
import os
import hashlib
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parent
RESULTS = ROOT / 'results'
FIGURES = RESULTS / "figures"
FIGURES.mkdir(parents=True, exist_ok=True)
rows = list(csv.DictReader((RESULTS / 'benchmark_raw.csv').open()))
summary = []
for distribution in ['uniform', 'clustered']:
    for count in [1000, 10000]:
        group = [r for r in rows if r['distribution'] == distribution and int(r['n']) == count]
        record = {'distribution': distribution, 'n': count, 'queries': int(group[0]['queries']), 'repeats': len(group)}
        for key in ['build_ms', 'linear_ms', 'kd_ms']:
            values = [float(r[key]) for r in group]
            record[key] = statistics.median(values)
            record[key + '_min'] = min(values)
            record[key + '_max'] = max(values)
        record['total_kd_ms'] = statistics.median(float(r['build_ms']) + float(r['kd_ms']) for r in group)
        record['linear_checks_per_query'] = int(group[0]['linear_checks']) / record['queries']
        record['kd_checks_per_query'] = int(group[0]['kd_checks']) / record['queries']
        record['index_bytes'] = int(group[0]['index_bytes'])
        record['mismatches'] = sum(int(r['mismatches']) for r in group)
        summary.append(record)
(RESULTS / 'summary.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
with (RESULTS / 'summary.csv').open('w', newline='') as f:
    writer = csv.DictWriter(f, fieldnames=summary[0].keys())
    writer.writeheader()
    writer.writerows(summary)
metadata = {
    'platform': platform.platform(), 'processor': os.environ.get('PROCESSOR_IDENTIFIER', platform.processor()),
    'compiler': 'g++ 16.2.0 (MSYS2 UCRT64), C++17, -O2 -static',
    'data_seed': 12345, 'query_seed': 98765, 'date': '2026-11-10',
    'query_comparisons_in_tests': 2608, 'validation_checks': 3,
    'benchmark_queries_checked': sum(int(r['queries']) for r in rows),
    'independent_realizations_per_scenario': 1,
    'timing_repetitions_per_scenario': 5,
}
(RESULTS / 'environment.json').write_text(json.dumps(metadata, indent=2), encoding='utf-8')
plt.rcParams.update({'font.family': 'DejaVu Sans', 'font.size': 10, 'axes.spines.top': False, 'axes.spines.right': False})
fig, axes = plt.subplots(1, 2, figsize=(8, 3.5), constrained_layout=True)
for ax, distribution, title in zip(axes, ['uniform', 'clustered'], ['Uniformna raspodjela', 'Grupisana raspodjela']):
    points = list(csv.DictReader((ROOT / 'data' / f'{distribution}_1000.csv').open()))
    ax.scatter([float(p['x']) for p in points], [float(p['y']) for p in points], s=4, color='#15616D', alpha=.65)
    ax.set(xlim=(0,1000), ylim=(0,1000), xlabel='x [modelna jedinica]', ylabel='y [modelna jedinica]', title=title)
    ax.set_aspect('equal')
fig.savefig(FIGURES / 'raspodjele.pdf')
fig.savefig(FIGURES / 'raspodjele.png', dpi=160)
plt.close(fig)

labels = ['U, n=1.000', 'U, n=10.000', 'G, n=1.000', 'G, n=10.000']
fig, ax = plt.subplots(figsize=(7.3, 3.3), constrained_layout=True)
values = [r['kd_checks_per_query'] for r in summary]
bars = ax.bar(labels, values, color=['#15616D', '#15616D', '#BC6C25', '#BC6C25'], width=.55)
ax.bar_label(bars, labels=[f'{v:.2f}' for v in values], padding=4)
ax.set(ylabel='Prosječan broj izračunatih udaljenosti po upitu', ylim=(0, max(values)*1.23))
fig.savefig(FIGURES / 'provjere.pdf')
fig.savefig(FIGURES / 'provjere.png', dpi=160)
plt.close(fig)

fig, ax = plt.subplots(figsize=(7.3, 3.4), constrained_layout=True)
x = list(range(4))
width=.24
ax.bar([v-width for v in x], [r['linear_ms'] for r in summary], width, label='Linearna pretraga', color='#7C8791')
ax.bar(x, [r['kd_ms'] for r in summary], width, label='K-D upiti', color='#15616D')
ax.bar([v+width for v in x], [r['total_kd_ms'] for r in summary], width, label='Izgradnja + K-D upiti', color='#BC6C25')
ax.set_xticks(x,labels)
ax.set_ylabel('Medijana vremena za 1.000 upita [ms]')
ax.legend(frameon=False)
fig.savefig(FIGURES / 'vrijeme.pdf')
fig.savefig(FIGURES / 'vrijeme.png', dpi=160)
plt.close(fig)

checksums={str(p.relative_to(ROOT)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest() for p in (RESULTS/'benchmark_raw.csv', ROOT/'src'/'kd_tree.hpp', ROOT/'src'/'main.cpp')}
(RESULTS/'sha256.json').write_text(json.dumps(checksums,indent=2),encoding='utf-8')
print(json.dumps(summary,indent=2))
