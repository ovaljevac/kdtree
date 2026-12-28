#pragma once

#include <charconv>
#include <cstddef>
#include <stdexcept>
#include <string_view>
#include <vector>

inline std::size_t parsePositiveCount(std::string_view text) {
    if (text.empty()) throw std::invalid_argument("Expected a positive integer.");
    std::size_t value{};
    const auto end = text.data() + text.size();
    const auto parsed = std::from_chars(text.data(), end, value);
    if (parsed.ec != std::errc{} || parsed.ptr != end || value == 0) {
        throw std::invalid_argument("Expected a positive integer.");
    }
    return value;
}

inline std::vector<std::size_t> parseWorkerCounts(std::string_view text) {
    std::vector<std::size_t> workers;
    for (;;) {
        const auto delimiter = text.find(',');
        const auto count = parsePositiveCount(text.substr(0, delimiter));
        if (workers.empty() ? count != 1 : count <= workers.back()) {
            throw std::invalid_argument("Worker counts must start at 1 and increase.");
        }
        workers.push_back(count);
        if (delimiter == std::string_view::npos) return workers;
        text.remove_prefix(delimiter + 1);
    }
}

inline bool isClustered(std::string_view distribution) {
    if (distribution == "clustered") return true;
    if (distribution == "uniform") return false;
    throw std::invalid_argument("Choose uniform or clustered.");
}
