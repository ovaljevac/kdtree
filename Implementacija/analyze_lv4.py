"""Validate and summarize the repeated LV4 measurements for the ACM report."""

from collections import defaultdict
import csv
import json
from pathlib import Path
from statistics import median

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt


ROOT = Path(__file__).resolve().parent
RESULTS = ROOT / "results"
FIGURES = RESULTS / "figures"
LAYOUTS = ("uniform", "clustered")
SEEDS = (12345, 23456, 34567)
WORKERS = (1, 2, 4)
BUILD_REPETITIONS = {10000: 3, 100000: 3, 500000: 3}
QUERY_REPETITIONS = {1000: 5, 10000000: 2, 30000000: 1}


def samples(values):
    return {"min": min(values), "median": median(values), "max": max(values)}


def read_groups(filename, size_column, time_column, repetitions):
    groups = defaultdict(dict)
    with (RESULTS / filename).open(newline="", encoding="utf-8") as source:
        for row in csv.DictReader(source):
            scenario = row["distribution"], int(row[size_column])
            key = int(row["station_seed"]), int(row["repeat"]), int(row["workers"])
            elapsed = float(row[time_column])
            if key in groups[scenario] or not 0 < elapsed < float("inf"):
                raise ValueError(f"Duplicate or invalid sample in {filename}: {scenario}, {key}")
            groups[scenario][key] = row
    if set(groups) != {(layout, size) for layout in LAYOUTS for size in repetitions}:
        raise ValueError(f"Missing or extra scenarios in {filename}")
    for (layout, size), group in groups.items():
        expected = {(seed, repeat, workers) for seed in SEEDS for workers in WORKERS
                    for repeat in range(1, repetitions[size] + 1)}
        if set(group) != expected:
            raise ValueError(f"Missing or extra samples in {filename}: {layout}, {size}")
    return groups


def summarize(groups, time_column, repetitions):
    summary = {}
    for layout in LAYOUTS:
        for size, repeats in repetitions.items():
            group = groups[layout, size]
            times, speedups = {}, {}
            for workers in WORKERS:
                worker_times, ratios = [], []
                for seed in SEEDS:
                    for repeat in range(1, repeats + 1):
                        serial = group[seed, repeat, 1]
                        current = group[seed, repeat, workers]
                        if time_column == "query_ms" and (
                            current["distance_checks"] != serial["distance_checks"]
                            or current["query_seed"] != "98765" or current["n"] != "10000"
                        ):
                            raise ValueError(f"Inconsistent query data for {layout}, {size}, {seed}")
                        elapsed = float(current[time_column])
                        worker_times.append(elapsed)
                        ratios.append(float(serial[time_column]) / elapsed)
                times[workers] = samples(worker_times)
                speedups[workers] = samples(ratios)
            summary[layout, size] = {"times_ms": times, "speedup": speedups, "runs_per_worker": len(SEEDS) * repeats}
    return summary


def number(value, decimals=2):
    return f"{value:.{decimals}f}".replace(".", ",")


def integer(value):
    return f"{value:,}".replace(",", r"\,")


def latex_rows(summary, sizes, scale):
    rows = []
    for layout, label in (("uniform", "U"), ("clustered", "G")):
        for size in sizes:
            record = summary[layout, size]
            digits = 3 if size == 1000 or scale == 1000 else 2
            times = [number(record["times_ms"][workers]["median"] / scale, digits) for workers in WORKERS]
            rows.append(" & ".join([label, integer(size), *times, number(record["speedup"][4]["median"])]) + r" \\")
    return "\n".join(rows)


def speedup_plot(summary, sizes, labels, xlabel, destination):
    fig, axes = plt.subplots(1, 2, figsize=(8, 3.05), sharey=True, constrained_layout=True)
    plt.rcParams["font.family"] = "DejaVu Sans"
    for ax, layout, title in zip(axes, LAYOUTS, ("Uniformna raspodjela", "Grupisana raspodjela")):
        ax.axhline(1, color="#607080", linestyle="--", linewidth=1)
        for workers, color, marker in ((2, "#15616D", "o"), (4, "#BC6C25", "s")):
            values = [summary[layout, size]["speedup"][workers] for size in sizes]
            medians = [value["median"] for value in values]
            differences = [[value["median"] - value["min"] for value in values],
                           [value["max"] - value["median"] for value in values]]
            ax.errorbar(range(len(sizes)), medians, yerr=differences, marker=marker,
                        color=color, capsize=3, linewidth=1.4, label=f"{workers} niti")
        ax.set_title(title, fontsize=11)
        ax.set_xticks(range(len(sizes)), labels)
        ax.set_xlabel(xlabel)
        ax.set_ylim(bottom=0)
        ax.grid(axis="y", alpha=.2)
        ax.spines[["top", "right"]].set_visible(False)
    axes[0].set_ylabel("Ubrzanje prema jednoj niti")
    axes[0].legend(loc="upper left", frameon=False, fontsize=9)
    fig.savefig(FIGURES / destination)
    plt.close(fig)


def main():
    build_groups = read_groups("benchmark_build_lv4.csv", "n", "build_ms", BUILD_REPETITIONS)
    query_groups = read_groups("benchmark_queries_lv4.csv", "queries", "query_ms", QUERY_REPETITIONS)
    build = summarize(build_groups, "build_ms", BUILD_REPETITIONS)
    query = summarize(query_groups, "query_ms", QUERY_REPETITIONS)
    records = {
        "build": [dict(distribution=layout, n=size, **entry) for (layout, size), entry in build.items()],
        "query": [dict(distribution=layout, queries=size, **entry) for (layout, size), entry in query.items()],
    }
    (RESULTS / "summary_lv4.json").write_text(json.dumps(records, indent=2), encoding="utf-8")

    macros = {
        "LvBuildRows": latex_rows(build, BUILD_REPETITIONS, 1),
        "LvShortRows": latex_rows(query, (1000,), 1),
        "LvLongRows": latex_rows(query, (10000000, 30000000), 1000),
        "LvBuildUN": number(build["uniform", 500000]["speedup"][4]["median"]),
        "LvBuildGR": number(build["clustered", 500000]["speedup"][4]["median"]),
        "LvQueryUN": number(query["uniform", 30000000]["speedup"][4]["median"]),
        "LvQueryGR": number(query["clustered", 30000000]["speedup"][4]["median"]),
        "LvBuildChecks": integer(sum(int(row["verified_queries"]) for group in build_groups.values() for row in group.values())),
        "LvQueryChecks": integer(sum(size for (_, size), group in query_groups.items() for key in group if key[2] != 1)),
    }
    for layout, suffix in (("uniform", "UN"), ("clustered", "GR")):
        long_group = query_groups[layout, 30000000]
        visits = [int(long_group[seed, 1, 1]["distance_checks"]) / 30_000_000 for seed in SEEDS]
        macros["LvVisits" + suffix] = number(min(visits)) + "--" + number(max(visits))
        spread = query[layout, 30000000]["speedup"][4]
        macros["LvQuerySpread" + suffix] = number(spread["min"]) + "--" + number(spread["max"])
    commands = "\n".join("\\newcommand{\\" + name + "}{" + value + "}" for name, value in macros.items())
    FIGURES.mkdir(parents=True, exist_ok=True)
    (FIGURES / "lv4_results.tex").write_text(commands + "\n", encoding="utf-8")
    speedup_plot(build, BUILD_REPETITIONS, ["10.000", "100.000", "500.000"], "Broj aerodroma", "lv4_izgradnja.pdf")
    speedup_plot(query, QUERY_REPETITIONS, ["1.000", "10 miliona", "30 miliona"], "Broj upita", "lv4_upiti.pdf")
    print(f"Validated {sum(map(len, build_groups.values()))} build and {sum(map(len, query_groups.values()))} query measurements.")


if __name__ == "__main__":
    main()
