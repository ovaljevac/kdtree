const algorithms = (() => {
    const airports = Object.freeze([
        {id: 0, label: 'A', x: 2, y: 3},
        {id: 1, label: 'B', x: 5, y: 4},
        {id: 2, label: 'C', x: 9, y: 6},
        {id: 3, label: 'D', x: 4, y: 7},
        {id: 4, label: 'E', x: 8, y: 1},
        {id: 5, label: 'F', x: 7, y: 2},
    ].map(Object.freeze));

    function randomScenario(count) {
        // At most one airport per grid cell keeps nearby runways legible.
        const columns = count <= 16 ? 4 : 6;
        const cells = Array.from({length: columns * columns}, (_, index) => index);
        const points = [];
        for (let id = 0; id < count; id++) {
            const choice = Math.floor(Math.random() * cells.length);
            const [cell] = cells.splice(choice, 1);
            const position = band => Math.round((band + 0.5) * 100 / columns +
                (Math.random() - 0.5) * 40 / columns) / 10;
            const letter = String.fromCharCode(65 + id % 26);
            points.push({id, label: id < 26 ? letter : `A${letter}`,
                x: position(cell % columns), y: position(Math.floor(cell / columns))});
        }
        const query = {x: Math.floor(Math.random() * 101) / 10, y: Math.floor(Math.random() * 101) / 10};
        return {airports: points, query};
    }

    function buildTree(points, depth = 0) {
        if (points.length === 0) return null;
        const axis = depth % 2 === 0 ? 'x' : 'y';
        const sorted = [...points].sort((a, b) => a[axis] - b[axis] || a.id - b.id);
        const median = Math.floor(sorted.length / 2);
        return {
            airport: sorted[median], axis,
            left: buildTree(sorted.slice(0, median), depth + 1),
            right: buildTree(sorted.slice(median + 1), depth + 1),
        };
    }

    function differenceInTenths(a, b) {
        return Math.round(a * 10) - Math.round(b * 10);
    }

    function consider(airport, query, best) {
        // The simulation uses tenths. Square integers before converting to avoid false tie differences.
        const dx = differenceInTenths(query.x, airport.x);
        const dy = differenceInTenths(query.y, airport.y);
        const distanceSquared = (dx * dx + dy * dy) / 100;
        if (!best || distanceSquared < best.distanceSquared ||
            (distanceSquared === best.distanceSquared && airport.id < best.airport.id)) {
            best = {airport, distanceSquared};
        }
        return {best, distanceSquared};
    }

    function collectIds(node) {
        if (!node) return [];
        return [node.airport.id, ...collectIds(node.left), ...collectIds(node.right)];
    }

    function splitRegion(bounds, axis, value) {
        if (axis === 'x') return [{...bounds, maxX: value}, {...bounds, minX: value}];
        return [{...bounds, maxY: value}, {...bounds, minY: value}];
    }

    function traceKd(tree, query) {
        const steps = [];
        let best = null;

        function search(node, bounds) {
            if (!node) return;
            const {airport, axis} = node;
            const candidate = consider(airport, query, best);
            best = candidate.best;
            const delta = differenceInTenths(query[axis], airport[axis]);
            const onLeft = delta < 0;
            const [leftBounds, rightBounds] = splitRegion(bounds, axis, airport[axis]);
            steps.push({kind: 'visit', node, airport, bounds, best, side: onLeft ? 'lijevo' : 'desno',
                distanceSquared: candidate.distanceSquared});
            search(onLeft ? node.left : node.right, onLeft ? leftBounds : rightBounds);

            const far = onLeft ? node.right : node.left;
            if (!far) return;
            const farBounds = onLeft ? rightBounds : leftBounds;
            const splitDistanceSquared = delta * delta / 100;
            // Equality can still improve the result by finding a smaller airport ID.
            const visitFar = splitDistanceSquared <= best.distanceSquared;
            steps.push({kind: visitFar ? 'cross' : 'prune', node, bounds, best,
                farBounds, splitDistanceSquared, skipped: visitFar ? [] : collectIds(far)});
            if (visitFar) search(far, farBounds);
        }

        const bounds = {minX: 0, maxX: 10, minY: 0, maxY: 10};
        search(tree, bounds);
        return [...steps, {kind: 'done', best}];
    }

    function traceLinear(points, query) {
        const steps = [];
        let best = null;
        for (const airport of points) {
            const candidate = consider(airport, query, best);
            best = candidate.best;
            steps.push({kind: 'visit', airport, best, distanceSquared: candidate.distanceSquared});
        }
        return [...steps, {kind: 'done', best}];
    }

    return {airports, randomScenario, buildTree, traceKd, traceLinear};
})();
