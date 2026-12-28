#pragma once
#include "kd_tree.hpp"
#include <future>

// ParGeo, Appendix C.1.3: distribute independent queries over a shared tree.
inline std::vector<std::optional<SearchResult>> nearestBatch(
    const KdTree& tree, const std::vector<Point>& queries, std::size_t workers) {
    if (workers == 0) {
        throw std::invalid_argument("At least one worker is required.");
    }

    std::vector<std::optional<SearchResult>> results(queries.size());
    if (queries.empty()) {
        return results;
    }

    workers = std::min(workers, queries.size());
    const auto searchRange = [&](std::size_t begin, std::size_t end) {
        for (std::size_t i = begin; i < end; ++i) {
            results[i] = tree.nearest(queries[i]);
        }
    };

    const std::size_t blockSize = queries.size() / workers;
    const std::size_t extra = queries.size() % workers;
    const std::size_t firstEnd = blockSize + (extra > 0 ? 1 : 0);
    std::vector<std::future<void>> tasks;
    tasks.reserve(workers - 1);
    std::size_t begin = firstEnd;
    for (std::size_t worker = 1; worker < workers; ++worker) {
        const std::size_t end = begin + blockSize + (worker < extra ? 1 : 0);
        tasks.push_back(std::async(std::launch::async, searchRange, begin, end));
        begin = end;
    }

    // The caller processes the first block. Each task writes to a separate range.
    searchRange(0, firstEnd);
    for (auto& task : tasks) {
        task.get();
    }
    return results;
}
