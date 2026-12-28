function createFlightScene(canvas) {
    const ctx = canvas.getContext('2d');
    const headings = [0.34, -0.27, 0.12, -0.37, 0.29, -0.12];
    const colors = {idle: '#89aeb4', visited: '#85dce9', best: '#b1f279', skipped: '#81909a', plane: '#ffbc78'};
    let state;
    let flightState;
    let camera;
    let width;
    let height;

    function project([x, y, z = 0]) {
        const {s, c, rise, lift, scale, cx, cy} = camera;
        const dx = x - 5;
        const dy = y - 5;
        const depth = dx * s + dy * c;
        return {x: cx + (dx * c - dy * s) * scale,
            y: cy - (depth * rise + z * lift) * scale, depth: depth * lift - z * rise};
    }

    function pointFromScreen(x, y) {
        if (!camera) return null;
        const {s, c, rise, scale, cx, cy} = camera;
        const dx = (x - cx) / scale;
        const dy = (cy - y) / (scale * rise);
        return {x: dx * c + dy * s + 5, y: -dx * s + dy * c + 5};
    }

    function path(points, closed) {
        ctx.beginPath();
        points.forEach((point, index) => {
            if (index === 0) ctx.moveTo(point.x, point.y);
            else ctx.lineTo(point.x, point.y);
        });
        if (closed) ctx.closePath();
    }

    function polygon(points, fill, stroke) {
        path(points.map(project), true);
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
    }

    function line(points, color, dash = [], weight = 1) {
        path(points.map(project), false);
        ctx.strokeStyle = color;
        ctx.lineWidth = weight;
        ctx.setLineDash(dash);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    function rectangle(bounds, z = 0) {
        const {minX, maxX, minY, maxY} = bounds;
        return [[minX, minY, z], [maxX, minY, z], [maxX, maxY, z], [minX, maxY, z]];
    }

    function localTransform(x, y, z, angle, scale = 1) {
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        return ([along, across, up = 0]) => [x + scale * (along * cos - across * sin),
            y + scale * (along * sin + across * cos), z + scale * up];
    }

    function circle(x, y, radius, z = 0) {
        return Array.from({length: 56}, (_, i) => {
            const t = i / 56 * Math.PI * 2;
            return [x + radius * Math.cos(t), y + radius * Math.sin(t), z];
        });
    }

    function terrain() {
        const boundary = {minX: -0.32, maxX: 10.32, minY: -0.32, maxY: 10.32};
        const top = rectangle(boundary);
        const base = rectangle(boundary, -0.34);
        for (let i = 0; i < top.length; i++) {
            const j = (i + 1) % top.length;
            polygon([top[i], top[j], base[j], base[i]], i % 2 ? '#1b3b3c' : '#254748', '#35585b');
        }
        polygon(top, '#19352f', '#48716b');
        for (let x = 0; x < 10; x++) {
            for (let y = 0; y < 10; y++) {
                const shade = ((x * 13 + y * 7 + x * y * 11) % 17) / 17;
                polygon(rectangle({minX: x, maxX: x + 1, minY: y, maxY: y + 1}),
                    `rgba(96, 147, 114, ${0.025 + shade * 0.085})`);
            }
        }
        for (let i = 0; i <= 10; i++) {
            line([[i, 0], [i, 10]], '#44615a');
            line([[0, i], [10, i]], '#44615a');
        }
    }

    function drawSearch() {
        const {step, best, query} = state;
        const board = {minX: 0, maxX: 10, minY: 0, maxY: 10};
        ctx.save();
        path(rectangle(board).map(project), true);
        ctx.clip();
        if (step?.kind === 'prune') polygon(rectangle(step.farBounds), '#08131585');
        if (step?.kind === 'cross') polygon(rectangle(step.farBounds), '#66cfe52b');
        if (best && best.distanceSquared > 0) {
            const ring = circle(query.x, query.y, Math.sqrt(best.distanceSquared));
            polygon(ring, '#b1f27912');
            line([...ring, ring[0]], '#b1f279a0', [5, 5]);
            line([[query.x, query.y], [best.airport.x, best.airport.y]], colors.best, [6, 4], 2);
        }
        ctx.restore();
        if (step?.node) {
            const {axis, airport} = step.node;
            const b = step.bounds;
            const split = axis === 'x'
                ? [[airport.x, b.minY, 0], [airport.x, b.maxY, 0]]
                : [[b.minX, airport.y, 0], [b.maxX, airport.y, 0]];
            const raised = split.map(([x, y]) => [x, y, state.top ? 0 : 0.72]);
            polygon([...split, ...raised.reverse()], '#68d9f039', '#7ed9eb90');
            line(split, '#8ae5f4', [5, 4], 1.8);
        }
    }

    function runway(airport, style, heading, scale) {
        const place = localTransform(airport.x, airport.y, 0.015, heading, scale);
        const surface = (x1, x2, y1, y2) => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]].map(place);
        polygon(surface(-0.83, 0.83, -0.23, 0.24), '#243c3e');
        polygon(surface(-0.77, 0.77, -0.145, 0.145), style === 'skipped' ? '#39494b' : '#344950', colors[style]);
        polygon(surface(-0.30, 0.57, 0.20, 0.54), '#3b5356');
        line([[-0.63, 0], [0.64, 0]].map(place), '#d7e9ea', [4, 4], 1.1);
        for (const end of [-0.68, 0.68]) {
            line([[end, -0.096], [end, 0.096]].map(place), '#eef7f2', [], 1.2);
        }
    }

    function addMesh(faces, points, color, place) {
        const world = points.map(place);
        const depth = world.reduce((sum, point) => sum + project(point).depth, 0) / world.length;
        faces.push({world, color, depth});
    }

    function building(faces, place, x1, x2, y1, y2, z) {
        const b = {minX: x1, maxX: x2, minY: y1, maxY: y2};
        const base = rectangle(b, 0.04);
        const roof = rectangle(b, z);
        const tones = ['#567279', '#6e8a90', '#93acaf', '#5b7679'];
        for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4;
            addMesh(faces, [base[i], base[j], roof[j], roof[i]], tones[i], place);
        }
        addMesh(faces, roof, '#b0c7c9', place);
    }

    function airplaneModel(faces, place, accent) {
        function fuselage(sections, offset, tones) {
            const rings = sections.map(([x, radiusY, radiusZ]) => Array.from({length: 12}, (_, i) => {
                const a = (i / 12) * Math.PI * 2;
                return [x, offset[0] + Math.cos(a) * radiusY, offset[1] + Math.sin(a) * radiusZ];
            }));
            for (let r = 0; r < rings.length - 1; r++) {
                for (let i = 0; i < 12; i++) {
                    const j = (i + 1) % 12;
                    const shade = Math.sin((i + 0.5) * Math.PI / 6);
                    const color = shade > 0.55 ? tones[0] : shade > -0.35 ? tones[1] : tones[2];
                    addMesh(faces, [rings[r][i], rings[r + 1][i], rings[r + 1][j], rings[r][j]], color, place);
                }
            }
        }
        for (const side of [-1, 1]) {
            addMesh(faces, [[0.34, 0.10 * side, -0.03], [-0.35, 0.99 * side, 0.02],
                [-0.58, 0.95 * side, 0.02], [-0.19, 0.10 * side, -0.04]], '#e6f2f4', place);
            addMesh(faces, [[-0.47, 0.08 * side, 0.07], [-0.79, 0.45 * side, 0.10],
                [-0.94, 0.38 * side, 0.10], [-0.75, 0.07 * side, 0.07]], '#b4d0d6', place);
            fuselage([[-0.26, 0.02, 0.02], [-0.20, 0.09, 0.09], [0.10, 0.09, 0.09], [0.15, 0.035, 0.035]],
                [side * 0.41, -0.10], ['#b2cdd3', '#90aeb6', '#53747f']);
        }
        fuselage([[-0.93, 0.026, 0.03], [-0.65, 0.13, 0.12], [0.48, 0.145, 0.15],
            [0.73, 0.125, 0.11], [0.93, 0.018, 0.02]], [0, 0], ['#f4fcff', '#c4d9df', '#7e9da8']);
        addMesh(faces, [[-0.54, 0, 0.07], [-0.78, 0, 0.50], [-0.94, 0, 0.50], [-0.85, 0, 0.03]], accent, place);
        addMesh(faces, [[0.55, -0.102, 0.126], [0.55, 0.102, 0.126], [0.68, 0.081, 0.104], [0.68, -0.081, 0.104]], '#224552', place);
    }

    function airplane(faces, query) {
        const altitude = 1.4;
        const place = localTransform(query.x, query.y, altitude, 0.16, 1.15);
        if (!state.top) {
            polygon(circle(query.x, query.y, 0.28), '#ffbc782d');
            line([[query.x, query.y], [query.x, query.y, altitude]], colors.plane, [4, 4], 1.4);
        }
        airplaneModel(faces, place, colors.plane);
        return project([query.x, query.y, altitude + 0.25]);
    }

    function label(anchor, text, color, used, preferRight) {
        ctx.font = '600 12px Segoe UI, sans-serif';
        const w = Math.ceil(ctx.measureText(text).width) + 14;
        const h = 23;
        const right = [12, -27];
        const left = [-w - 12, -27];
        const options = [preferRight ? right : left, preferRight ? left : right,
            [12, 12], [-w - 12, 12], [-w / 2, -43], [-w / 2, 23]];
        const positions = options.map(([dx, dy]) => ({x: Math.max(4, Math.min(width - w - 4, anchor.x + dx)),
            y: Math.max(4, Math.min(height - h - 42, anchor.y + dy)), w, h}));
        const box = positions.find(p => used.every(q => p.x + w + 3 < q.x || q.x + q.w + 3 < p.x ||
            p.y + h + 3 < q.y || q.y + q.h + 3 < p.y)) || positions[0];
        used.push(box);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(anchor.x, anchor.y);
        ctx.lineTo(Math.max(box.x, Math.min(box.x + w, anchor.x)), box.y + h / 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.roundRect(box.x, box.y, w, h, 5);
        ctx.fillStyle = '#0a191fe9';
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.textBaseline = 'middle';
        ctx.fillText(text, box.x + 7, box.y + h / 2);
    }

    function fitCanvas() {
        const rect = canvas.getBoundingClientRect();
        width = rect.width;
        height = rect.height;
        if (!width || !height) return false;
        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        const pixelWidth = Math.round(width * pixelRatio);
        const pixelHeight = Math.round(height * pixelRatio);
        if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
            canvas.width = pixelWidth;
            canvas.height = pixelHeight;
        }
        ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
        return true;
    }

    function paintBackground() {
        const background = ctx.createRadialGradient(width * 0.5, height * 0.43, 20, width * 0.5, height * 0.43, width * 0.62);
        background.addColorStop(0, '#183238');
        background.addColorStop(1, '#0b1b22');
        ctx.fillStyle = background;
        ctx.fillRect(0, 0, width, height);
    }

    function render(nextState = state) {
        if (!nextState) return;
        state = nextState;
        if (!fitCanvas()) return;
        const yaw = state.top ? 0 : 0.32;
        const tilt = state.top ? Math.PI / 2 : 0.60;
        const span = 10.64 * (Math.cos(yaw) + Math.sin(yaw));
        const scale = Math.min((width - 54) / span, (height - 95) / (span * Math.sin(tilt) + (state.top ? 0 : 1.55)));
        camera = {s: Math.sin(yaw), c: Math.cos(yaw), rise: Math.sin(tilt), lift: Math.cos(tilt),
            scale, cx: width * 0.5, cy: height * 0.51};

        paintBackground();
        terrain();
        drawSearch();

        const faces = [];
        const labels = [];
        const airportScale = state.airports.length > 16 ? 0.62 : 1;
        for (const airport of state.airports) {
            const style = state.best?.airport.id === airport.id ? 'best' : state.visited.has(airport.id) ? 'visited'
                : state.skipped.has(airport.id) ? 'skipped' : 'idle';
            const heading = headings[airport.id % headings.length];
            runway(airport, style, heading, airportScale);
            const place = localTransform(airport.x, airport.y, 0, heading, airportScale);
            building(faces, place, -0.19, 0.33, 0.32, 0.49, 0.22);
            building(faces, place, 0.39, 0.52, 0.32, 0.48, 0.36);
            labels.push({anchor: project([airport.x, airport.y]), text: airport.label, color: colors[style]});
        }
        const planeAnchor = airplane(faces, state.query);
        faces.sort((a, b) => b.depth - a.depth);
        for (const face of faces) polygon(face.world, face.color);
        const used = [];
        label(planeAnchor, 'Avion', colors.plane, used, false);
        for (const item of labels) label(item.anchor, item.text, item.color, used, true);

        const axes = project([0, 0]);
        const axisX = project([1.2, 0]);
        const axisY = project([0, 1.2]);
        line([[0, 0], [1.15, 0]], '#9cb7bd', [], 1.3);
        line([[0, 0], [0, 1.15]], '#9cb7bd', [], 1.3);
        ctx.fillStyle = '#dae9e9';
        ctx.font = '600 11px Consolas, monospace';
        ctx.fillText('X', axisX.x + 4, axisX.y + 2);
        ctx.fillText('Y', axisY.x - 9, axisY.y - 4);
        ctx.fillText('0', axes.x - 9, axes.y + 10);
    }

    function drawBuilds() {
        const yaw = 0.20;
        const tilt = 0.52;
        const scale = Math.min((width - 24) / 11.2, (height - 28) / 5.25);
        camera = {s: Math.sin(yaw), c: Math.cos(yaw), rise: Math.sin(tilt), lift: Math.cos(tilt),
            scale, cx: width * 0.5, cy: height * 0.61};
        paintBackground();
        const tree = [
            [0, 6.4, 2.1], [-0.70, 5.5, 1.15], [0.70, 5.5, 1.15],
            [-1.12, 4.4, 0.34], [-0.39, 4.4, 0.34], [0.39, 4.4, 0.34], [1.12, 4.4, 0.34]
        ];
        const activation = [0.23, 0.41, 0.72, 0.55, 0.62, 0.87, 0.94];
        const parallelActivation = [0.23, 0.53, 0.53, 0.83, 0.90, 0.83, 0.90];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        flightState.lanes.forEach((lane, index) => {
            const x = 5 + (index - (flightState.lanes.length - 1) / 2) * 3.35;
            const progress = Math.min(1, flightState.elapsed / lane.time);
            const color = index === 0 ? colors.visited : colors.best;
            const bounds = {minX: x - 1.48, maxX: x + 1.48, minY: 3.7, maxY: 7.0};
            polygon(rectangle(bounds, -0.16), '#18383a', '#335861');
            polygon(rectangle(bounds), '#142c32', progress === 1 ? color : '#3b5a63');
            const points = tree.map(([offset, y, z]) => [x + offset, y, z]);
            const reveal = lane.parallel ? parallelActivation : activation;
            points.forEach((position, node) => {
                if (node === 0) return;
                const parent = Math.floor((node - 1) / 2);
                const visible = progress >= reveal[node];
                line([points[parent], position], visible ? color : '#355763', visible ? [] : [3, 4], visible ? 2 : 1);
            });
            points.forEach((position, node) => {
                const p = project(position);
                ctx.fillStyle = progress >= reveal[node] ? color : '#294857';
                ctx.strokeStyle = progress >= reveal[node] ? '#0e252d' : '#61797f';
                ctx.lineWidth = 1.4;
                ctx.beginPath();
                ctx.arc(p.x, p.y, Math.min(node === 0 ? 9 : 7, scale * 0.17), 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            });
            const caption = project([x, 3.1]);
            ctx.font = '600 12px Segoe UI, sans-serif';
            ctx.fillStyle = color;
            ctx.fillText(lane.name, caption.x, caption.y + 7);
            ctx.font = '600 13px Consolas, monospace';
            ctx.fillStyle = '#d5e6e9';
            ctx.fillText(lane.timeLabel, caption.x, caption.y + 26);
        });
        ctx.textAlign = 'start';
    }

    function renderFlights(nextState = flightState) {
        if (!nextState) return;
        flightState = nextState;
        if (!fitCanvas()) return;
        if (flightState.build) {
            drawBuilds();
            return;
        }
        const nameFont = '600 12px Segoe UI, sans-serif';
        const timeFont = '600 12px Consolas, monospace';
        const phaseFont = '500 11px Segoe UI, sans-serif';
        const phases = {building: 'Izgradnja', searching: 'Obrada upita', finished: 'Završeno'};
        ctx.font = nameFont;
        const nameMargin = Math.max(...flightState.lanes.map(lane => ctx.measureText(lane.name).width)) + 16;
        ctx.font = timeFont;
        const timeWidth = Math.max(...flightState.lanes.map(lane => ctx.measureText(lane.timeLabel).width)) + 12;
        ctx.font = phaseFont;
        const phaseWidth = flightState.lanes.some(lane => lane.buildTime)
            ? Math.max(...Object.values(phases).map(text => ctx.measureText(text).width)) : 0;
        const timeMargin = Math.max(timeWidth, phaseWidth) + 16;
        const sceneWidth = Math.max(1, width - nameMargin - timeMargin);
        const yaw = 0.12;
        const laneSpacing = 2.9;
        const widthScale = sceneWidth / 12.8;
        const minimumLaneGap = phaseWidth ? 36 : 24;
        const rise = Math.min(0.84, Math.max(Math.sin(0.47), minimumLaneGap / (widthScale * Math.cos(yaw) * laneSpacing)));
        const scale = Math.min(widthScale, (height - 32) / (10.3 * rise + 1.25));
        camera = {s: Math.sin(yaw), c: Math.cos(yaw), rise, lift: Math.sqrt(1 - rise * rise),
            scale, cx: nameMargin + sceneWidth * 0.5, cy: height * 0.54};
        paintBackground();

        const base = {minX: -0.6, maxX: 10.6, minY: 0.05, maxY: 9.95};
        polygon(rectangle(base, -0.27), '#18383a', '#335861');
        polygon(rectangle(base), '#142c32', '#3b5a63');
        const faces = [];
        const annotations = [];
        flightState.lanes.forEach((lane, index) => {
            const y = 5.05 + ((flightState.lanes.length - 1) / 2 - index) * laneSpacing;
            const color = lane.color ?? (index === 0 ? colors.visited : colors.best);
            const buildTime = lane.buildTime ?? 0;
            const building = flightState.elapsed < buildTime;
            const progress = Math.max(0, Math.min(1, (flightState.elapsed - buildTime) / (lane.time - buildTime)));
            const x = 1.0 + progress * 7.0;
            const runwayArea = {minX: 7.15, maxX: 9.0, minY: y - 1.02, maxY: y + 1.02};
            polygon(rectangle({minX: -0.45, maxX: 10.45, minY: y - 1.15, maxY: y + 1.15}), '#1a363d');
            polygon(rectangle(runwayArea, 0.02), '#30484e', progress === 1 ? color : '#61797f');
            line([[1.0, y], [7.13, y]], '#7b929d', [4, 6], 1.0);
            if (building) {
                const ready = flightState.elapsed / buildTime;
                line([[0.32, y - 0.82], [2.16, y - 0.82]], '#61797f', [], 2.5);
                line([[0.32, y - 0.82], [0.32 + ready * 1.84, y - 0.82]], colors.plane, [], 2.5);
            }
            if (progress > 0) line([[1.0, y], [x, y]], color, [], 2.0);
            for (let dash = 0; dash < 5; dash++) {
                const stripe = 7.27 + dash * 0.32;
                line([[stripe, y, 0.04], [stripe + 0.15, y, 0.04]], '#d4e5e6', [], 1.0);
            }
            for (const [offsetX, offsetY] of [[0.31, -0.55], [-0.50, 0], [0.31, 0.55]]) {
                const planeX = x + offsetX;
                const planeY = y + offsetY;
                const altitude = building || progress === 1 ? 0.13 : 0.48;
                polygon(circle(planeX, planeY, 0.21), '#06171e90');
                airplaneModel(faces, localTransform(planeX, planeY, altitude, 0, 0.50), color);
            }
            const finished = progress === 1;
            const nameAnchor = project([base.minX, y]);
            const timeAnchor = project([runwayArea.maxX, y, 0.02]);
            const phase = buildTime ? (building ? phases.building : finished ? phases.finished : phases.searching) : '';
            annotations.push({lane, color, building, finished, nameAnchor, timeAnchor, phase});
        });
        faces.sort((a, b) => b.depth - a.depth).forEach(face => polygon(face.world, face.color));
        ctx.textBaseline = 'middle';
        for (const {lane, color, building, finished, nameAnchor, timeAnchor, phase} of annotations) {
            ctx.font = nameFont;
            ctx.fillStyle = color;
            ctx.textAlign = 'right';
            ctx.fillText(lane.name, Math.max(nameAnchor.x - 8, 6 + ctx.measureText(lane.name).width), nameAnchor.y);
            ctx.textAlign = 'left';

            ctx.font = timeFont;
            const badgeWidth = ctx.measureText(lane.timeLabel).width + 12;
            const badgeHeight = 20;
            const phaseHeight = phase ? 12 : 0;
            const phaseGap = phase ? 2 : 0;
            const badgeTop = timeAnchor.y - (badgeHeight + phaseHeight + phaseGap) / 2;
            const labelX = Math.min(timeAnchor.x + 8, width - Math.max(badgeWidth, phase ? phaseWidth : 0) - 6);
            ctx.fillStyle = finished ? color : '#0a1a20';
            ctx.beginPath();
            ctx.roundRect(labelX, badgeTop, badgeWidth, badgeHeight, 4);
            ctx.fill();
            ctx.fillStyle = finished ? '#0b2318' : '#d5e6e9';
            ctx.fillText(lane.timeLabel, labelX + 6, badgeTop + badgeHeight / 2);
            if (phase) {
                ctx.font = phaseFont;
                ctx.fillStyle = building ? colors.plane : color;
                ctx.fillText(phase, labelX, badgeTop + badgeHeight + phaseGap + phaseHeight / 2);
            }
        }
        ctx.textAlign = 'start';
    }

    new ResizeObserver(() => { if (flightState) renderFlights(); else render(); }).observe(canvas);
    return {render, renderFlights, pointFromScreen};
}
