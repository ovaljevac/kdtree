#include "datasets.hpp"
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <string>

using Clock = std::chrono::steady_clock;
double milliseconds(Clock::time_point start, Clock::time_point end) {
    return std::chrono::duration<double, std::milli>(end - start).count();
}

void demo() {
    const std::vector<Station> stations{{0,{2,3}},{1,{5,4}},{2,{9,6}},
                                        {3,{4,7}},{4,{8,1}},{5,{7,2}}};
    const Point query{9,2};
    const KdTree tree(stations);
    const auto linear = linearNearest(stations, query).value();
    const auto kd = tree.nearest(query).value();
    std::cout << "Query: (9, 2)\nNearest station: " << kd.stationId
              << " at (8, 1)\nSquared distance: " << kd.distanceSquared
              << "\nDistance checks: linear=" << linear.distanceChecks
              << ", kd=" << kd.distanceChecks << '\n';
    if (linear.stationId != kd.stationId) throw std::runtime_error("Demo mismatch");
}

void benchmark(const std::filesystem::path& output) {
    std::filesystem::create_directories(output);
    std::filesystem::create_directories("data");
    std::ofstream raw(output / "benchmark_raw.csv");
    raw << "distribution,n,queries,repeat,build_ms,linear_ms,kd_ms,linear_checks,kd_checks,index_bytes,mismatches,checksum\n";
    raw << std::setprecision(10);
    constexpr std::size_t queryCount = 1000;
    constexpr int repeats = 5;
    const auto queries = generateQueries(queryCount, 98765);
    for (bool clustered : {false, true}) {
        const std::string name = clustered ? "clustered" : "uniform";
        for (std::size_t count : {1000u, 10000u}) {
            const auto stations = generateStations(count, clustered, 12345);
            if (count == 1000) {
                std::ofstream data("data/" + name + "_1000.csv");
                data << "id,x,y\n" << std::setprecision(17);
                for (const auto& station : stations)
                    data << station.id << ',' << station.position.x << ',' << station.position.y << '\n';
            }
            for (int repeat = 0; repeat < repeats; ++repeat) {
                const auto startBuild = Clock::now();
                const KdTree tree(stations);
                const double buildMs = milliseconds(startBuild, Clock::now());
                std::size_t linearChecks=0, kdChecks=0, mismatches=0, checksum=0;
                std::vector<SearchResult> linearResults(queryCount), kdResults(queryCount);
                auto runLinear = [&] {
                    const auto start = Clock::now();
                    for (std::size_t i=0; i<queryCount; ++i)
                        linearResults[i] = linearNearest(stations, queries[i]).value();
                    return milliseconds(start, Clock::now());
                };
                auto runKd = [&] {
                    const auto start = Clock::now();
                    for (std::size_t i=0; i<queryCount; ++i)
                        kdResults[i] = tree.nearest(queries[i]).value();
                    return milliseconds(start, Clock::now());
                };
                // Alternate timing order to reduce systematic order effects.
                double linearMs, kdMs;
                if (repeat % 2 == 0) { linearMs=runLinear(); kdMs=runKd(); }
                else { kdMs=runKd(); linearMs=runLinear(); }
                for (std::size_t i=0; i<queryCount; ++i) {
                    linearChecks += linearResults[i].distanceChecks;
                    kdChecks += kdResults[i].distanceChecks;
                    checksum += kdResults[i].stationId;
                    if (linearResults[i].stationId != kdResults[i].stationId ||
                        linearResults[i].distanceSquared != kdResults[i].distanceSquared)
                        ++mismatches;
                }
                raw << name << ',' << count << ',' << queryCount << ',' << repeat
                    << ',' << buildMs << ',' << linearMs << ',' << kdMs
                    << ',' << linearChecks << ',' << kdChecks << ',' << tree.indexBytes()
                    << ',' << mismatches << ',' << checksum << '\n';
                if (mismatches) throw std::runtime_error("Benchmark correctness failure");
            }
            std::cout << "Completed " << name << ": " << count << " stations\n";
        }
    }
    std::ofstream queryFile("data/queries_1000.csv");
    queryFile << "x,y\n" << std::setprecision(17);
    for (Point query : queries) queryFile << query.x << ',' << query.y << '\n';
}

int main(int argc, char** argv) {
    try {
        const std::string mode = argc > 1 ? argv[1] : "demo";
        if (mode == "demo") demo();
        else if (mode == "benchmark") benchmark(argc > 2 ? argv[2] : "results");
        else throw std::invalid_argument("Usage: kd_demo.exe [demo|benchmark [output_dir]]");
    } catch (const std::exception& error) {
        std::cerr << error.what() << '\n';
        return 1;
    }
}
