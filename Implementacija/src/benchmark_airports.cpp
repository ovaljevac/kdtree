#include "batch_search.hpp"
#include "benchmark_options.hpp"
#include <array>
#include <chrono>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <string>

namespace {
using Clock = std::chrono::steady_clock;
constexpr double radiusKm = 6371.0;
constexpr double radians = 3.14159265358979323846 / 180.0;
constexpr std::array<std::size_t, 4> workerCounts{1, 2, 4, 8};

struct Locations {
    std::vector<Station> airports;
    std::vector<Station> queries;
};

Point onSphere(double latitude, double longitude) {
    if (!(std::abs(latitude) <= 90 && std::abs(longitude) <= 180)) {
        throw std::invalid_argument("Invalid geographic coordinates");
    }
    const double phi = latitude * radians;
    const double lambda = longitude * radians;
    const double parallel = radiusKm * std::cos(phi);
    return {parallel * std::cos(lambda), parallel * std::sin(lambda), radiusKm * std::sin(phi)};
}

Locations loadLocations(const char* filename) {
    std::ifstream input(filename);
    std::string line;
    if (!std::getline(input, line) || line.rfind("id,latitude_deg,longitude_deg,", 0) != 0) {
        throw std::runtime_error("Expected the prepared OurAirports CSV");
    }
    Locations locations;
    while (std::getline(input, line)) {
        std::istringstream row(line);
        std::string id, latitude, longitude;
        if (!std::getline(row, id, ',') || !std::getline(row, latitude, ',') ||
            !std::getline(row, longitude, ',')) {
            throw std::runtime_error("Incomplete airport record");
        }
        const Station airport{parsePositiveCount(id), onSphere(std::stod(latitude), std::stod(longitude))};
        // Keep real locations out of the index when using them as queries.
        auto& destination = airport.id % 5 == 0 ? locations.queries : locations.airports;
        destination.push_back(airport);
    }
    if (locations.airports.empty() || locations.queries.empty()) {
        throw std::runtime_error("Both the index and query set must be nonempty");
    }
    return locations;
}

double elapsed(Clock::time_point start) {
    return std::chrono::duration<double, std::milli>(Clock::now() - start).count();
}

using Results = std::vector<std::optional<SearchResult>>;

void checkResults(const Results& results, const Results& reference, bool checkVisits) {
    if (results.size() != reference.size()) throw std::runtime_error("Wrong result count");
    for (std::size_t i = 0; i < results.size(); ++i) {
        if (!results[i] || !reference[i] || results[i]->stationId != reference[i]->stationId ||
            results[i]->distanceSquared != reference[i]->distanceSquared ||
            (checkVisits && results[i]->distanceChecks != reference[i]->distanceChecks)) {
            throw std::runtime_error("Result mismatch for query " + std::to_string(i));
        }
    }
}

void validate(const Locations& data, const std::vector<Point>& points, const Results& reference) {
    Results linear(points.size());
    const auto start = Clock::now();
    for (std::size_t i = 0; i < points.size(); ++i) {
        linear[i] = linearNearest(data.airports, points[i]);
    }
    const double time = elapsed(start);
    checkResults(reference, linear, false);
    std::cerr << "Linear reference: " << time << " ms, " << points.size() << " queries, 0 mismatches\n";
    std::cout << "query_id,nearest_id,distance_km,checks\n";
    for (std::size_t i = 0; i < points.size(); ++i) {
        const auto& result = *reference[i];
        const double chord = std::sqrt(result.distanceSquared);
        const double arc = 2 * radiusKm * std::asin(std::min(1.0, chord / (2 * radiusKm)));
        std::cout << data.queries[i].id << ',' << result.stationId << ',' << arc << ','
                  << result.distanceChecks << '\n';
    }
}

void measure(const Locations& data, const std::vector<Point>& points, const Results& reference) {
    constexpr std::size_t repetitions = 11;
    constexpr std::size_t batches = 30;
    std::cout << "repeat,workers,build_ms,query_ms,checks,queries\n";
    for (std::size_t round = 0; round < repetitions; ++round) {
        for (std::size_t offset = 0; offset < workerCounts.size(); ++offset) {
            const auto workers = workerCounts[(round + offset) % workerCounts.size()];
            const auto start = Clock::now();
            const KdTree tree(data.airports, workers, 3);
            const double buildTime = elapsed(start);
            double queryTime = 0;
            for (std::size_t batch = 0; batch < batches; ++batch) {
                const auto queryStart = Clock::now();
                const auto results = nearestBatch(tree, points, workers);
                queryTime += elapsed(queryStart);
                checkResults(results, reference, true);
            }
            std::size_t checks = 0;
            for (const auto& result : reference) checks += result->distanceChecks;
            std::cout << round + 1 << ',' << workers << ',' << buildTime << ','
                      << queryTime / batches << ',' << checks << ',' << points.size() << '\n';
        }
    }
}

void profile(const Locations& data, const std::vector<Point>& points, const Results& reference,
             std::size_t workers, std::size_t batches, bool buildOnly) {
    const KdTree tree(data.airports, workers, 3);
    double total = 0;
    for (std::size_t i = 0; i < batches; ++i) {
        const auto start = Clock::now();
        if (buildOnly) {
            const KdTree index(data.airports, workers, 3);
            total += elapsed(start);
            if (index.size() != data.airports.size()) throw std::runtime_error("Incomplete index");
        } else {
            const auto results = nearestBatch(tree, points, workers);
            total += elapsed(start);
            checkResults(results, reference, true);
        }
    }
    std::cout << "workers,batches,mean_ms\n" << workers << ',' << batches << ',' << total / batches << '\n';
}
}

int main(int argc, char** argv) {
    try {
        if (argc != 3 && argc != 5) {
            throw std::invalid_argument("Usage: kd_airports airports.csv validate|measure|query|build [workers batches]");
        }
        const auto data = loadLocations(argv[1]);
        std::vector<Point> points;
        for (const auto& query : data.queries) points.push_back(query.position);
        const KdTree serial(data.airports, 1, 3);
        const auto reference = nearestBatch(serial, points, 1);
        std::cout << std::setprecision(12);
        const std::string mode = argv[2];
        if (mode == "validate" && argc == 3) validate(data, points, reference);
        else if (mode == "measure" && argc == 3) measure(data, points, reference);
        else if ((mode == "query" || mode == "build") && argc == 5) {
            profile(data, points, reference, parsePositiveCount(argv[3]), parsePositiveCount(argv[4]), mode == "build");
        } else throw std::invalid_argument("Invalid benchmark mode");
    } catch (const std::exception& e) {
        std::cerr << e.what() << '\n';
        return 1;
    }
}
