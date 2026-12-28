"""Collect real VTune results and keep program output separate from profiler summaries."""
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parent
VTUNE = Path(r'C:\Program Files (x86)\Intel\oneAPI\vtune\2024.3\bin64\vtune.exe')
PROGRAMS = ROOT.parent / 'Aplikacija/Program'


def profile(name, executable, *args):
    result = ROOT / 'profiles' / name
    if result.exists():
        raise FileExistsError(result)
    command = [str(VTUNE), '-collect', 'hotspots', '-knob', 'sampling-mode=sw',
               '-knob', 'enable-characterization-insights=false', '-q', '-result-dir',
               str(result), '--', str(PROGRAMS / executable), '--csv', 'uniform', *args]
    print('Collecting', name, flush=True)
    process = subprocess.run(command, capture_output=True, text=True, errors='replace')
    report = ROOT / 'reports' / name
    report.with_suffix('.log').write_text(process.stderr, encoding='utf8')
    process.check_returncode()
    lines = process.stdout.splitlines()
    csv = [line for line in lines if line.startswith(('distribution,', 'uniform,'))]
    if len(csv) < 2 or not (result / (name + '.vtune')).is_file():
        raise ValueError('Missing benchmark results for ' + name)
    report.with_suffix('.csv').write_text('\n'.join(csv) + '\n', encoding='utf8')
    summary = [line for line in lines if line not in csv]
    if not any('Elapsed Time:' in s for s in summary):
        summary = subprocess.run([str(VTUNE), '-report', 'summary', '-r', str(result),
                                  '-report-knob', 'show-issues=false', '-q'],
                                 capture_output=True, text=True, check=True).stdout.splitlines()
    report.with_suffix('.txt').write_text('\n'.join(summary) + '\n', encoding='utf8')
    print(name, next((s for s in summary if 'Elapsed Time:' in s), ''), flush=True)


if __name__ == '__main__':
    for threads in sys.argv[1:] or ('1', '2', '4', '8'):
        profile('pipeline_' + threads, 'kd_pipeline.exe', '500000', '5000000', threads)
    profile('queries_1_2_4_8', 'kd_parallel.exe', '500000', '5000000', '1,2,4,8')
    profile('build_1_2_4_8', 'kd_build.exe', '500000', '1,2,4,8')
