"""Calculate per-round speedups and median timings for the OurAirports benchmark."""
from csv import DictReader, DictWriter
from pathlib import Path
from statistics import median

results = Path(__file__).resolve().parent / "results"
with (results / "airports_benchmark.csv").open(encoding="utf-8-sig") as stream:
    rows = list(DictReader(stream))

timings = {}
for row in rows:
    build = float(row["build_ms"])
    query = float(row["query_ms"])
    timings[int(row["workers"]), int(row["repeat"])] = (build, query, build + query)

summary = []
for workers in sorted({key[0] for key in timings}):
    rounds = sorted(r for n, r in timings if n == workers)
    result = {"workers": workers}
    for index, phase in enumerate(("build", "query", "total")):
        current = [timings[workers, r][index] for r in rounds]
        serial = [timings[1, r][index] for r in rounds]
        result[phase + "_ms"] = median(current)
        result[phase + "_speedup"] = median(a / b for a, b in zip(serial, current))
    result["queries_per_second"] = int(rows[0]["queries"]) * 1000 / result["query_ms"]
    summary.append(result)

with (results / "airports_summary.csv").open("w", encoding="utf-8", newline="") as stream:
    writer = DictWriter(stream, fieldnames=list(summary[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(summary)
