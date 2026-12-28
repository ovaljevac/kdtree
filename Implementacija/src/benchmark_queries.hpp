#pragma once
#include "batch_search.hpp"
#include "datasets.hpp"
#include <chrono>
#include <ostream>

struct QueryMeasurement {
    std::vector<double> times;
    std::uint64_t distanceChecks = 0;
};

struct QueryRun {
    const KdTree* tree;
    std::size_t workers;
};

using Batch = std::vector<std::optional<SearchResult>>;

inline void verifyResults(const Batch& results, const Batch& expected, std::size_t startIndex) {
    if (results.size() != expected.size()) throw std::runtime_error("Unexpected batch size.");
    for (std::size_t i = 0; i < results.size(); ++i) {
        if (!results[i] || !expected[i] || results[i]->stationId != expected[i]->stationId ||
            results[i]->distanceSquared != expected[i]->distanceSquared ||
            results[i]->distanceChecks != expected[i]->distanceChecks) {
            throw std::runtime_error("Parallel result mismatch at query " + std::to_string(startIndex + i));
        }
    }
}

inline QueryMeasurement measureQueries(const std::vector<QueryRun>& configurations, std::size_t queryCount,
                                       std::size_t orderOffset, std::ostream* progress = nullptr) {
    using Clock = std::chrono::steady_clock;
    constexpr std::size_t blockSize = 500000;
    constexpr std::size_t progressStep = 5000000;
    QueryMeasurement run{std::vector<double>(configurations.size())};
    std::mt19937 generator(98765);
    for (std::size_t startIndex = 0; startIndex < queryCount; startIndex += blockSize) {
        const auto queries = generateQueries(std::min(blockSize, queryCount - startIndex), generator);
        std::vector<Batch> results(configurations.size());
        const std::size_t orderStart = (orderOffset + startIndex / blockSize) % configurations.size();
        for (std::size_t offset = 0; offset < configurations.size(); ++offset) {
            const std::size_t index = (orderStart + offset) % configurations.size();
            const auto& configuration = configurations[index];
            const auto start = Clock::now();
            results[index] = nearestBatch(*configuration.tree, queries, configuration.workers);
            run.times[index] += std::chrono::duration<double, std::milli>(Clock::now() - start).count();
        }
        for (std::size_t index = 1; index < configurations.size(); ++index) {
            verifyResults(results[index], results[0], startIndex);
        }
        for (const auto& result : results[0]) run.distanceChecks += result.value().distanceChecks;
        const std::size_t done = startIndex + queries.size();
        if (progress && (done % progressStep == 0 || done == queryCount)) {
            *progress << "queries " << done << ' ' << queryCount << std::endl;
        }
    }
    return run;
}
