#pragma once
#include "kd_tree.hpp"
#include <array>
#include <cstdint>
#include <random>
#include <string>

inline std::vector<Station> generateStations(std::size_t count, bool clustered,
                                              std::uint32_t seed) {
    std::mt19937 generator(seed);
    std::uniform_real_distribution<double> uniform(0.0, 1000.0);
    std::normal_distribution<double> offset(0.0, 45.0);
    std::uniform_int_distribution<int> chooseCenter(0, 2);
    const std::array<Point, 3> centers{{{200, 200}, {750, 250}, {500, 800}}};
    std::vector<Station> stations;
    stations.reserve(count);
    for (std::size_t id = 0; id < count; ++id) {
        Point point;
        if (clustered) {
            const Point center = centers[chooseCenter(generator)];
            point = {std::clamp(center.x + offset(generator), 0.0, 1000.0),
                     std::clamp(center.y + offset(generator), 0.0, 1000.0)};
        } else point = {uniform(generator), uniform(generator)};
        stations.push_back({id, point});
    }
    return stations;
}

inline std::vector<Point> generateQueries(std::size_t count, std::mt19937& generator) {
    std::uniform_real_distribution<double> uniform(0.0, 1000.0);
    std::vector<Point> queries;
    queries.reserve(count);
    for (std::size_t i = 0; i < count; ++i)
        queries.push_back({uniform(generator), uniform(generator)});
    return queries;
}

inline std::vector<Point> generateQueries(std::size_t count, std::uint32_t seed) {
    std::mt19937 generator(seed);
    return generateQueries(count, generator);
}
