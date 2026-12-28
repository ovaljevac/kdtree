"""Run Intel VTune Hotspots on the checked-in OurAirports dataset."""
from datetime import datetime
from pathlib import Path
import shutil
import subprocess

here = Path(__file__).resolve().parent
project = here.parents[1] / "Implementacija"
exe = project / "build/kd_airports.exe"
data = project / "data/airports.csv"
vtune = shutil.which("vtune") or r"C:\Program Files (x86)\Intel\oneAPI\vtune\2024.3\bin64\vtune.exe"
output = here.parent / "profiles" / datetime.now().strftime("airports_%Y%m%d_%H%M%S")
output.mkdir(parents=True)

for mode, repetitions in (("query", 1000), ("build", 300)):
    for workers in (1, 2, 4, 8):
        name = f"{mode}_{workers}"
        result = output / name
        print(name, flush=True)
        command = [
            vtune, "-collect", "hotspots", "-knob", "sampling-mode=sw",
            "-knob", "enable-characterization-insights=false", "-q",
            "-result-dir", str(result), "--", str(exe), str(data), mode,
            str(workers), str(repetitions),
        ]
        run = subprocess.run(command, check=True, stdout=subprocess.PIPE, text=True)
        report = run.stdout
        if "Elapsed Time:" not in report:
            report += subprocess.check_output(
                [vtune, "-report", "summary", "-r", str(result), "-q"], text=True
            )
        (output / f"{name}.txt").write_text(report, encoding="utf-8")
