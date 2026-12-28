#pragma once
#include <algorithm>
#include <cmath>
#include <cstddef>
#include <future>
#include <limits>
#include <optional>
#include <stdexcept>
#include <unordered_set>
#include <vector>

struct Point {
    double x;
    double y;
    double z = 0;

    double coordinate(int axis) const {
        if (axis == 0) return x;
        return axis == 1 ? y : z;
    }

    bool valid() const {
        return std::abs(x) <= 1e12 && std::abs(y) <= 1e12 && std::abs(z) <= 1e12;
    }
};

struct Station {
    std::size_t id;
    Point position;
};

struct SearchResult {
    std::size_t stationId = std::numeric_limits<std::size_t>::max();
    double distanceSquared = std::numeric_limits<double>::infinity();
    std::size_t distanceChecks = 0;
};

inline double squaredDistance(Point a, Point b) {
    const double dx = a.x - b.x;
    const double dy = a.y - b.y;
    const double dz = a.z - b.z;
    return dx * dx + dy * dy + dz * dz;
}






// Baseline: exactly one distance calculation for every station.
inline std::optional<SearchResult> linearNearest(const std::vector<Station>& stations, Point query) {
    if (!query.valid()) {
        throw std::invalid_argument("Coordinates must be finite and within +/-1e12.");
    }
    if (stations.empty()) {
        return std::nullopt;
    }

    SearchResult best;
    for (const Station& station : stations) {
        const double distanceSquared = squaredDistance(query, station.position);
        ++best.distanceChecks;

        if (distanceSquared < best.distanceSquared ||
            (distanceSquared == best.distanceSquared && station.id < best.stationId)) {
            best.stationId = station.id;
            best.distanceSquared = distanceSquared;
        }
    }
    return best;
}









class KdTree {
public:
    explicit KdTree(const std::vector<Station>& stations, std::size_t buildWorkers = 1,
                    int dimensions = 2) : dimensions_(dimensions) {
        if (dimensions != 2 && dimensions != 3) {
            throw std::invalid_argument("Expected two or three dimensions.");
        }
        if (buildWorkers == 0) {
            throw std::invalid_argument("At least one build worker is required.");
        }
        validateStations(stations);

        // Partition a copy so the caller can still use the original station order.
        std::vector<Station> stationsToPartition = stations;
        nodes_.resize(stations.size());
        root_ = build(stationsToPartition, 0, stations.size(), 0, buildWorkers);
    }

    std::optional<SearchResult> nearest(Point query) const {
        if (!query.valid()) {
            throw std::invalid_argument("Coordinates must be finite and within +/-1e12.");
        }
        if (root_ == noNode) {
            return std::nullopt;
        }

        SearchResult best;
        search(root_, query, best);
        return best;
    }

    std::size_t size() const { return nodes_.size(); }
    // Index storage only; excludes allocator metadata and temporary build data.
    std::size_t indexBytes() const { return nodes_.capacity() * sizeof(Node); }

private:
    static constexpr std::size_t noNode = std::numeric_limits<std::size_t>::max();
    static constexpr std::size_t minParallelStations = 16384;
    struct Node {
        Station station;
        std::size_t left = noNode;
        std::size_t right = noNode;
        int axis = 0;
    };
    std::vector<Node> nodes_;
    std::size_t root_ = noNode;
    int dimensions_;









    static void validateStations(const std::vector<Station>& stations) {
        std::unordered_set<std::size_t> stationIds;
        for (const Station& station : stations) {
            if (!station.position.valid()) {
                throw std::invalid_argument("Coordinates must be finite and within +/-1e12.");
            }
            if (!stationIds.insert(station.id).second) {
                throw std::invalid_argument("Station identifiers must be unique.");
            }
        }
    }

    std::size_t build(std::vector<Station>& stations, std::size_t begin, std::size_t end,
                      int depth, std::size_t workers) {
        if (begin == end) {
            return noNode;
        }

        const int splitAxis = depth % dimensions_;
        const std::size_t median = begin + (end - begin) / 2;
        const auto compareOnAxis = [splitAxis](const Station& a, const Station& b) {
            const double aCoordinate = a.position.coordinate(splitAxis);
            const double bCoordinate = b.position.coordinate(splitAxis);
            return aCoordinate == bCoordinate ? a.id < b.id : aCoordinate < bCoordinate;
        };

        // Put the median in place and partition the stations on either side.
        std::nth_element(stations.begin() + begin, stations.begin() + median,
                         stations.begin() + end, compareOnAxis);
        Node& node = nodes_[median];
        node = {stations[median], noNode, noNode, splitAxis};
        if (workers > 1 && end - begin >= minParallelStations) {
            // Disjoint ranges of stations and preallocated node slots are safe to update at once.
            const std::size_t leftWorkers = workers / 2;
            auto left = std::async(std::launch::async, [this, &stations, begin, median, depth, leftWorkers] {
                return build(stations, begin, median, depth + 1, leftWorkers);
            });
            node.right = build(stations, median + 1, end, depth + 1, workers - leftWorkers);
            node.left = left.get();
        } else {
            node.left = build(stations, begin, median, depth + 1, 1);
            node.right = build(stations, median + 1, end, depth + 1, 1);
        }
        return median;
    }









    void search(std::size_t index, Point query, SearchResult& best) const {
        if (index == noNode) {
            return;
        }

        const Node& node = nodes_[index];
        const double distanceSquared = squaredDistance(query, node.station.position);
        ++best.distanceChecks;

        if (distanceSquared < best.distanceSquared ||
            (distanceSquared == best.distanceSquared && node.station.id < best.stationId)) {
            best.stationId = node.station.id;
            best.distanceSquared = distanceSquared;
        }

        const double delta = query.coordinate(node.axis) - node.station.position.coordinate(node.axis);
        const bool queryIsOnLeft = delta < 0;
        const std::size_t nearBranch = queryIsOnLeft ? node.left : node.right;
        const std::size_t farBranch = queryIsOnLeft ? node.right : node.left;
        search(nearBranch, query, best);

        // The split gives a lower bound for every station in the far branch.
        // Check equality too, since a station there can win by having a smaller ID.
        const double distanceToSplitSquared = delta * delta;
        if (distanceToSplitSquared <= best.distanceSquared) {
            search(farBranch, query, best);
        }
    }
};
