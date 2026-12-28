#include "../src/datasets.hpp"
#include "../src/batch_search.hpp"
#include <iostream>

std::size_t checked = 0;
void require(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}
void compare(const std::vector<Station>& stations, const std::vector<Point>& queries) {
    const KdTree tree(stations);
    require(tree.size() == stations.size(), "Index size differs");
    for (Point query : queries) {
        const auto expected = linearNearest(stations, query);
        const auto actual = tree.nearest(query);
        require(expected.has_value() == actual.has_value(), "Empty result mismatch");
        if (expected) {
            require(actual->stationId == expected->stationId, "Nearest ID mismatch");
            require(actual->distanceSquared == expected->distanceSquared, "Distance mismatch");
            require(actual->distanceChecks <= stations.size(), "Repeated node visit");
        }
        ++checked;
    }
}

void testParallelBatch() {
    const KdTree tree({{5, {-1, 0}}, {1, {1, 0}}, {4, {0, 2}}});
    const std::vector<Point> queries{{0, 0}, {-1, 0}, {0, 2}, {1, 0}, {9, 6}, {-3, 2}, {0, -2}};
    for (const std::size_t workers : {1u, 2u, 4u, 10u}) {
        const auto results = nearestBatch(tree, queries, workers);
        require(results.size() == queries.size(), "Batch size mismatch");
        for (std::size_t i = 0; i < queries.size(); ++i) {
            const auto expected = tree.nearest(queries[i]).value();
            require(results[i] && results[i]->stationId == expected.stationId &&
                results[i]->distanceSquared == expected.distanceSquared &&
                results[i]->distanceChecks == expected.distanceChecks, "Batch result or order mismatch");
        }
    }

    require(nearestBatch(tree, {}, 4).empty(), "Empty query list returned results");
    const KdTree empty({});
    const auto emptyResults = nearestBatch(empty, queries, 4);
    require(emptyResults.size() == queries.size(), "Empty tree batch size mismatch");
    for (const auto& result : emptyResults) {
        require(!result, "Empty tree returned a station");
    }

    bool propagated = false;
    try {
        nearestBatch(tree, {{0, 0}, {std::numeric_limits<double>::infinity(), 0}}, 2);
    } catch (const std::invalid_argument&) {
        propagated = true;
    }
    require(propagated, "Invalid query on another thread did not propagate");
}

void testParallelBuild() {
    const auto queries = generateQueries(41, 98765);
    for (const bool clustered : {false, true}) {
        // Both children exceed the task threshold, so four workers can be used.
        auto stations = generateStations(65537, clustered, 4769);
        stations[1].position = stations[0].position;
        auto testQueries = queries;
        testQueries.push_back(stations[0].position);
        const KdTree serial(stations);
        for (const std::size_t workers : {2u, 3u, 4u}) {
            const KdTree parallel(stations, workers);
            require(parallel.size() == serial.size(), "Parallel build size mismatch");
            for (const Point query : testQueries) {
                const SearchResult expected = linearNearest(stations, query).value();
                const SearchResult actual = parallel.nearest(query).value();
                require(actual.stationId == expected.stationId && actual.distanceSquared == expected.distanceSquared,
                    "Parallel build differs from linear search");
                require(actual.distanceChecks == serial.nearest(query)->distanceChecks,
                    "Parallel build changed the traversal");
            }
        }
    }
    const KdTree empty({}, 4);
    require(!empty.nearest({0, 0}), "Parallel empty tree returned a station");
    bool rejected = false;
    try { const KdTree invalid({}, 0); }
    catch (const std::invalid_argument&) { rejected = true; }
    require(rejected, "Zero build workers accepted");
}

int main() {
    try {
        const auto queries = generateQueries(100, 876);
        compare({},{{0,0}});
        compare({{0,{1,1}}},{{1,1},{-2,4},{1e6,-1e6}});
        compare({{9,{0,0}},{2,{0,0}},{5,{1,0}}},{{0,0},{0.5,0},{-10,0}});
        compare({{5,{-1,0}},{1,{1,0}},{4,{0,-1}},{3,{0,1}}},{{0,0}});
        std::vector<Station> line;
        for (std::size_t i=0;i<200;++i) line.push_back({i,{double(i)-100,0}});
        compare(line,queries);
        compare({{0,{-1e6,-1e6}},{1,{1e6,1e6}},{2,{0,0}}},queries);
        for (std::uint32_t seed=0;seed<12;++seed)
            for (bool clustered:{false,true})
                compare(generateStations(1+seed*47,clustered,seed),generateQueries(100,seed+100));
        bool rejected=false;
        try { const KdTree duplicateIds({{1,{0,0}},{1,{1,1}}}); }
        catch (const std::invalid_argument&) { rejected=true; }
        require(rejected,"Duplicate IDs accepted");
        rejected=false;
        try { const KdTree invalid({{0,{std::numeric_limits<double>::quiet_NaN(),0}}}); }
        catch (const std::invalid_argument&) { rejected=true; }
        require(rejected,"NaN accepted");
        rejected=false;
        try { const KdTree empty({}); empty.nearest({std::numeric_limits<double>::infinity(),0}); }
        catch (const std::invalid_argument&) { rejected=true; }
        require(rejected,"Invalid query accepted");
        testParallelBatch();
        testParallelBuild();
        std::cout << "PASS: " << checked << " query comparisons + 3 validation checks\n";
        std::cout << "PASS: parallel batch order, empty inputs and worker exception propagation\n";
        std::cout << "PASS: 252 parallel build queries, empty tree and worker validation\n";
    } catch (const std::exception& error) {
        std::cerr << "FAIL: " << error.what() << '\n';
        return 1;
    }
}
