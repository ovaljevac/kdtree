"""Run the supplied KD-tree benchmarks without profiler overhead."""
import csv
import io
import subprocess
from pathlib import Path
from time import perf_counter

ROOT = Path(__file__).resolve().parent
PROGRAM = ROOT.parent / 'Aplikacija/Program/kd_pipeline.exe'
THREADS = (1, 2, 4, 8)
STATIONS = 500_000
QUERIES = 5_000_000
REPETITIONS = 5


def measure(layout, threads):
    args = [str(PROGRAM), '--csv', layout, str(STATIONS), str(QUERIES), str(threads)]
    start = perf_counter()
    proc = subprocess.run(args, capture_output=True, text=True, check=True)
    wall_ms = (perf_counter() - start) * 1000
    rows = list(csv.DictReader(io.StringIO(proc.stdout)))
    expected_modes = ['serial'] if threads == 1 else ['serial', 'lv3', 'lv34']
    if [r['mode'] for r in rows] != expected_modes:
        raise ValueError('Unexpected modes')
    if len({r['distance_checks'] for r in rows}) != 1:
        raise ValueError('Different distance counts')
    return rows, wall_ms


def main():
    fields = ['repeat', 'requested_threads', 'distribution', 'n', 'queries', 'mode',
              'build_workers', 'query_workers', 'build_ms', 'query_ms', 'total_ms',
              'process_ms', 'distance_checks']
    with (ROOT / 'measurements.csv').open('x', newline='', encoding='utf-8') as out:
        writer = csv.DictWriter(out, fieldnames=fields)
        writer.writeheader()
        for repeat in range(1, REPETITIONS + 1):
            order = THREADS[repeat-1:] + THREADS[:repeat-1]
            for layout in ('uniform', 'clustered'):
                for threads in order:
                    rows, wall_ms = measure(layout, threads)
                    for row in rows:
                        total = float(row['build_ms']) + float(row['query_ms'])
                        writer.writerow(dict(row, repeat=repeat, requested_threads=threads,
                                             total_ms=round(total, 6), process_ms=round(wall_ms, 6)))
                    out.flush()
                    print(repeat, layout, threads, 'threads', round(wall_ms/1000, 2), 's', flush=True)


if __name__ == '__main__':
    main()
