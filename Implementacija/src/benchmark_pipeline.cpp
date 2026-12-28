#include "benchmark_options.hpp"
#include "benchmark_queries.hpp"
#include <array>
#include <iomanip>
#include <iostream>
#include <string>

int main(int argc, char** argv) {
    try {
        if ((argc != 4 && argc != 6) || std::string(argv[1]) != "--csv") {
            throw std::invalid_argument("Usage: kd_pipeline --csv distribution [stations] queries [workers]");
        }
        const std::string distribution = argv[2];
        using Clock = std::chrono::steady_clock;
        const auto stationCount = argc == 6 ? parsePositiveCount(argv[3]) : 5000000;
        const auto queryCount = parsePositiveCount(argv[argc == 6 ? 4 : 3]);
        const auto workers = argc == 6 ? parsePositiveCount(argv[5]) : 4;
        const std::array<std::size_t, 3> buildWorkers{1, 1, workers};
        const std::array<std::size_t, 3> queryWorkers{1, workers, workers};
        constexpr std::array<const char*, 3> modes{"serial", "lv3", "lv34"};
        const std::size_t configurationCount = workers == 1 ? 1 : modes.size();

        std::vector<KdTree> trees;
        trees.reserve(configurationCount);
        std::vector<double> buildMs;
        {
            const auto stations = generateStations(stationCount, isClustered(distribution), 12345);
            for (std::size_t i = 0; i < configurationCount; ++i) {
                const auto start = Clock::now();
                trees.emplace_back(stations, buildWorkers[i]);
                buildMs.push_back(std::chrono::duration<double, std::milli>(Clock::now() - start).count());
                std::cerr << "build " << i + 1 << ' ' << configurationCount << std::endl;
            }
        }
        std::vector<QueryRun> configurations;
        for (std::size_t i = 0; i < trees.size(); ++i) configurations.push_back({&trees[i], queryWorkers[i]});
        const auto measured = measureQueries(configurations, queryCount, 0, &std::cerr);
        std::cout << "distribution,n,queries,mode,build_workers,query_workers,build_ms,query_ms,distance_checks\n"
                  << std::setprecision(12);
        for (std::size_t i = 0; i < trees.size(); ++i) {
            std::cout << distribution << ',' << stationCount << ',' << queryCount << ',' << modes[i] << ','
                      << buildWorkers[i] << ',' << queryWorkers[i] << ',' << buildMs[i] << ','
                      << measured.times[i] << ',' << measured.distanceChecks << '\n';
        }
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
