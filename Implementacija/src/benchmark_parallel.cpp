#include "benchmark_options.hpp"
#include "benchmark_queries.hpp"
#include <array>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <string>

const std::vector<std::size_t> defaultWorkers{1, 2, 4};
constexpr std::array<std::size_t, 3> queryCounts{1000, 10000000, 30000000};

std::vector<QueryRun> queryRuns(const KdTree& tree, const std::vector<std::size_t>& workerCounts) {
    std::vector<QueryRun> configurations;
    for (const auto workers : workerCounts) configurations.push_back({&tree, workers});
    return configurations;
}

void benchmarkQueries(std::ostream& csv, std::ostream& status, const KdTree& tree,
                      const std::string& distribution, std::size_t queryCount,
                      const std::vector<std::size_t>& workerCounts) {
    const std::size_t repeats = queryCount == queryCounts.front() ? 7 : 1;
    const auto configurations = queryRuns(tree, workerCounts);
    std::vector<std::vector<double>> times(workerCounts.size());
    for (std::size_t repeat = 0; repeat < repeats; ++repeat) {
        const QueryMeasurement run = measureQueries(configurations, queryCount, repeat);
        for (std::size_t index = 0; index < workerCounts.size(); ++index) {
            times[index].push_back(run.times[index]);
            csv << distribution << ',' << tree.size() << ',' << queryCount << ','
                << repeat + 1 << ',' << workerCounts[index] << ',' << run.times[index] << ','
                << run.distanceChecks << '\n';
        }
    }

    for (auto& samples : times) {
        std::sort(samples.begin(), samples.end());
    }
    const double baseline = times[0][repeats / 2];
    status << distribution << ", " << tree.size() << " stations, " << queryCount << " queries\n";
    for (std::size_t index = 0; index < workerCounts.size(); ++index) {
        const double median = times[index][repeats / 2];
        status << "  " << workerCounts[index] << " worker(s): " << std::fixed
               << std::setprecision(3) << median << " ms, " << std::setprecision(2)
               << baseline / median << "x speedup\n";
    }
}

void writeHeader(std::ostream& csv) {
    csv << "distribution,n,queries,repeat,workers,query_ms,distance_checks\n" << std::setprecision(10);
}

void runBenchmark(std::ostream& csv, std::ostream& status) {
    writeHeader(csv);
    constexpr std::size_t stationCount = 10000;
    for (const bool clustered : {false, true}) {
        const std::string distribution = clustered ? "clustered" : "uniform";
        const KdTree tree(generateStations(stationCount, clustered, 12345));
        for (const std::size_t queryCount : queryCounts) {
            benchmarkQueries(csv, status, tree, distribution, queryCount, defaultWorkers);
        }
    }
}

void runLv4Benchmark(std::ostream& csv, std::ostream& status) {
    csv << "distribution,n,queries,station_seed,query_seed,repeat,workers,query_ms,distance_checks\n"
        << std::setprecision(10);
    constexpr std::size_t stationCount = 10000;
    for (const bool clustered : {false, true}) {
        const char* distribution = clustered ? "clustered" : "uniform";
        for (const std::uint32_t seed : {12345u, 23456u, 34567u}) {
            // Use the same layout and one build worker for every query configuration.
            const KdTree tree(generateStations(stationCount, clustered, seed));
            const auto configurations = queryRuns(tree, defaultWorkers);
            constexpr std::array<std::size_t, queryCounts.size()> repetitions{5, 2, 1};
            for (std::size_t scenario = 0; scenario < queryCounts.size(); ++scenario) {
                const std::size_t count = queryCounts[scenario];
                for (std::size_t repeat = 0; repeat < repetitions[scenario]; ++repeat) {
                    const QueryMeasurement run = measureQueries(configurations, count, repeat + seed);
                    for (std::size_t index = 0; index < defaultWorkers.size(); ++index) {
                        csv << distribution << ',' << stationCount << ',' << count << ',' << seed
                            << ",98765," << repeat + 1 << ',' << defaultWorkers[index] << ','
                            << run.times[index] << ',' << run.distanceChecks << '\n';
                    }
                    csv.flush();
                }
                status << distribution << ", seed " << seed << ": " << count
                       << " queries verified (" << repetitions[scenario] << " runs)" << std::endl;
            }
        }
    }
}

int main(int argc, char** argv) {
    try {
        if (argc > 1 && std::string(argv[1]) == "--csv") {
            if (argc == 2) runBenchmark(std::cout, std::cerr);
            else if (argc == 4) {
                const std::string distribution = argv[2];
                const std::string countText = argv[3];
                const auto count = std::find_if(queryCounts.begin(), queryCounts.end(), [&](std::size_t value) {
                    return std::to_string(value) == countText;
                });
                if ((distribution != "uniform" && distribution != "clustered") || count == queryCounts.end()) {
                    throw std::invalid_argument("Choose uniform or clustered and 1000, 10000000 or 30000000 queries.");
                }
                writeHeader(std::cout);
                const KdTree tree(generateStations(10000, isClustered(distribution), 12345));
                benchmarkQueries(std::cout, std::cerr, tree, distribution, *count, defaultWorkers);
            } else if (argc == 6) {
                const std::string distribution = argv[2];
                const auto stationCount = parsePositiveCount(argv[3]);
                const auto queryCount = parsePositiveCount(argv[4]);
                const auto workers = parseWorkerCounts(argv[5]);
                writeHeader(std::cout);
                const KdTree tree(generateStations(stationCount, isClustered(distribution), 12345));
                benchmarkQueries(std::cout, std::cerr, tree, distribution, queryCount, workers);
            } else throw std::invalid_argument("Usage: kd_parallel --csv [distribution [stations] queries [worker_counts]]");
            return 0;
        }
        const bool lv4 = argc > 1 && std::string(argv[1]) == "--lv4";
        const std::filesystem::path output = lv4 ? (argc > 2 ? argv[2] : "results/benchmark_queries_lv4.csv")
            : (argc > 1 ? argv[1] : "results/benchmark_parallel.csv");
        if (output.has_parent_path()) {
            std::filesystem::create_directories(output.parent_path());
        }
        std::ofstream csv(output);
        csv.exceptions(std::ios::failbit | std::ios::badbit);
        if (lv4) runLv4Benchmark(csv, std::cout);
        else runBenchmark(csv, std::cout);
        csv.close();
        std::cout << "All batch results match the single-query reference. Data: " << output.string() << '\n';
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
