#include "benchmark_options.hpp"
#include "datasets.hpp"
#include <array>
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>

using Clock = std::chrono::steady_clock;
const std::vector<std::size_t> defaultWorkers{1, 2, 4};
constexpr std::size_t repeats = 3;

void benchmarkBuild(std::ostream& output, const std::vector<Station>& stations,
                    const char* distribution, std::uint32_t seed, std::size_t repetitions,
                    const std::vector<std::size_t>& workerCounts) {
    const auto queries = generateQueries(128, 98765);
    std::vector<SearchResult> expected;
    {
        const KdTree reference(stations);
        for (const Point query : queries) {
            expected.push_back(reference.nearest(query).value());
        }
    }

    for (std::size_t repeat = 0; repeat < repetitions; ++repeat) {
        for (std::size_t offset = 0; offset < workerCounts.size(); ++offset) {
            const std::size_t workers = workerCounts[(repeat + offset) % workerCounts.size()];
            const auto start = Clock::now();
            const KdTree tree(stations, workers);
            const double buildMs = std::chrono::duration<double, std::milli>(Clock::now() - start).count();
            if (tree.size() != stations.size()) throw std::runtime_error("Build size mismatch.");
            for (std::size_t i = 0; i < queries.size(); ++i) {
                const SearchResult actual = tree.nearest(queries[i]).value();
                if (actual.stationId != expected[i].stationId || actual.distanceSquared != expected[i].distanceSquared ||
                    actual.distanceChecks != expected[i].distanceChecks) {
                    throw std::runtime_error("Parallel build query result mismatch.");
                }
            }
            output << distribution << ',' << stations.size() << ',' << seed << ',' << repeat + 1 << ','
                   << workers << ',' << buildMs << ',' << queries.size() << '\n';
        }
    }
    output.flush();
}

constexpr std::array<std::size_t, 3> stationCounts{10000, 100000, 500000};
constexpr std::array<std::size_t, 2> largeStationCounts{5000000, 10000000};
void writeHeader(std::ostream& output) {
    output << "distribution,n,station_seed,repeat,workers,build_ms,verified_queries\n" << std::setprecision(10);
}

void runBuildScenario(std::ostream& output, std::ostream& status, const char* layout, std::size_t count,
                      const std::vector<std::size_t>& workerCounts) {
    const bool clustered = isClustered(layout);
    constexpr std::array<std::uint32_t, 3> seeds{12345, 23456, 34567};
    const bool large = count >= largeStationCounts.front();
    const std::size_t seedCount = large ? 1 : seeds.size();
    for (std::size_t i = 0; i < seedCount; ++i) {
        const auto seed = seeds[i];
        benchmarkBuild(output, generateStations(count, clustered, seed), layout, seed,
                       large ? 1 : repeats, workerCounts);
    }
    status << layout << ": builds of " << count << " stations verified" << std::endl;
}

void runBenchmark(std::ostream& output, std::ostream& status) {
    writeHeader(output);
    for (const bool clustered : {false, true}) {
        const char* layout = clustered ? "clustered" : "uniform";
        for (const std::size_t count : stationCounts) {
            runBuildScenario(output, status, layout, count, defaultWorkers);
        }
    }
}

int main(int argc, char** argv) {
    try {
        if (argc > 1 && std::string(argv[1]) == "--csv") {
            if (argc != 4 && argc != 5) {
                throw std::invalid_argument("Usage: kd_build --csv distribution stations [worker_counts]");
            }
            const std::string layout = argv[2];
            const auto count = parsePositiveCount(argv[3]);
            const auto workers = argc == 5 ? parseWorkerCounts(argv[4]) : defaultWorkers;
            writeHeader(std::cout);
            runBuildScenario(std::cout, std::cerr, layout.c_str(), count, workers);
            return 0;
        }
        const std::filesystem::path destination = argc > 1 ? argv[1] : "results/benchmark_build_lv4.csv";
        if (destination.has_parent_path()) std::filesystem::create_directories(destination.parent_path());
        std::ofstream output(destination);
        output.exceptions(std::ios::failbit | std::ios::badbit);
        runBenchmark(output, std::cout);
        output.close();
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
