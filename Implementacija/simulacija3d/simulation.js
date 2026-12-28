(() => {
    const byId = id => document.getElementById(id);
    const {randomScenario, buildTree, traceKd, traceLinear} = algorithms;
    let airports = algorithms.airports;
    let tree = buildTree(airports);
    const map = byId('map');
    const scene = createFlightScene(map);
    const airportCount = byId('airport-count');
    const treeView = byId('tree-view');
    const treeScroll = treeView.parentElement;
    const treeLines = document.createElement('canvas');
    treeLines.setAttribute('aria-hidden', 'true');
    const sliders = {x: byId('query-x'), y: byId('query-y')};
    const controls = {play: byId('play'), next: byId('next'), previous: byId('previous'), reset: byId('reset')};
    const format = new Intl.NumberFormat('bs-BA', {maximumFractionDigits: 2});
    let query = {x: 9, y: 2};
    let mode = 'kd';
    let top = false;
    let stepCount = 0;
    let steps = [];
    let timer = null;
    let treeNodes = [];

    function coordinates(airport) {
        return `(${format.format(airport.x)}; ${format.format(airport.y)})`;
    }

    function drawEdges() {
        const w = treeView.clientWidth;
        const h = treeView.clientHeight;
        const scale = Math.min(window.devicePixelRatio || 1, 2);
        treeLines.width = w * scale;
        treeLines.height = h * scale;
        const ctx = treeLines.getContext('2d');
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        for (const node of treeNodes) {
            if (!node.parent) continue;
            ctx.beginPath();
            ctx.moveTo(node.parent.x * w, node.parent.y * h);
            ctx.lineTo(node.x * w, node.y * h);
            ctx.strokeStyle = node.element.classList.contains('skipped') ? '#3a4c54' : '#507482';
            ctx.setLineDash(node.element.classList.contains('skipped') ? [4, 4] : []);
            ctx.lineWidth = 1.4;
            ctx.stroke();
        }
    }

    function layoutNodes() {
        treeView.replaceChildren(treeLines);
        treeNodes = [];
        const dense = mode === 'kd' && airports.length >= 8;
        const depth = Math.floor(Math.log2(airports.length));
        const columns = airports.length > 6 ? 4 : 3;
        const rows = Math.ceil(airports.length / columns);
        treeView.style.minWidth = dense && airports.length > 12 ? `${Math.ceil((airports.length - 1) * 24 / 0.84)}px` : '';
        treeView.style.height = `${Math.max(222, mode === 'kd' ? (depth + 1) * 52 : rows * 49)}px`;
        treeScroll.scrollLeft = 0;
        treeView.classList.toggle('dense', dense);
        function addNode(airport, axis, x, y, parent = null) {
            const element = document.createElement('div');
            element.className = 'node';
            element.style.left = `${x * 100}%`;
            element.style.top = `${y * 100}%`;
            const label = document.createElement('span');
            label.textContent = airport.label;
            const division = document.createElement('small');
            division.textContent = axis ? `${axis}${dense ? '=' : ' = '}${format.format(airport[axis])}` : coordinates(airport);
            element.append(label, division);
            treeView.append(element);
            const node = {airport, axis, x, y, parent, element};
            treeNodes.push(node);
            return node;
        }
        function layoutTree(node, x, depth, offset, parent) {
            if (!node) return;
            const placed = addNode(node.airport, node.axis, x, 0.15 + depth * 0.34, parent);
            layoutTree(node.left, x - offset, depth + 1, offset / 2, placed);
            layoutTree(node.right, x + offset, depth + 1, offset / 2, placed);
        }
        function layoutDenseTree() {
            const positions = new Map();
            function rank(node) {
                if (!node) return;
                rank(node.left);
                positions.set(node.airport.id, 0.08 + 0.84 * positions.size / (airports.length - 1));
                rank(node.right);
            }
            function place(node, level, parent) {
                if (!node) return;
                const placed = addNode(node.airport, node.axis, positions.get(node.airport.id), 0.1 + 0.8 * level / depth, parent);
                place(node.left, level + 1, placed);
                place(node.right, level + 1, placed);
            }
            rank(tree);
            place(tree, 0, null);
        }
        if (dense) layoutDenseTree();
        else if (mode === 'kd') layoutTree(tree, 0.5, 0, 0.26, null);
        else {
            airports.forEach((airport, index) => addNode(airport, null,
                (index % columns + 0.5) / columns, (Math.floor(index / columns) + 0.5) / rows));
        }
    }

    function summarizeStep(step) {
        if (!step) {
            const text = mode === 'kd' ? `Pretraga kreće od korijena ${tree.airport.label}. Prvo se obilazi strana podjele na kojoj je avion.`
                : `Aerodromi se provjeravaju redom, od ${airports[0].label} do ${airports.at(-1).label}.`;
            return ['Spremno za pretragu', text];
        }
        if (step.kind === 'visit') {
            const {airport, node, distanceSquared} = step;
            const distance = `Do aviona je d² = ${format.format(distanceSquared)}.`;
            let direction = '';
            if (node && (node.left || node.right)) {
                const child = step.side === 'lijevo' ? node.left : node.right;
                const sign = step.side === 'lijevo' ? '<' : '≥';
                direction = child ? ` Na osi ${node.axis} vrijedi ${format.format(query[node.axis])} ${sign} ${format.format(airport[node.axis])}, pa prvo idemo ${step.side} u čvor ${child.airport.label}.`
                    : ' Bliža grana je prazna, pa slijedi provjera druge grane.';
            } else if (node) direction = ' Čvor nema djece. Vraćamo se prema korijenu.';
            return [`Provjera aerodroma ${airport.label}`, distance + direction];
        }
        if (step.kind === 'done') {
            const best = step.best.airport;
            const kdChecks = steps.filter(item => item.kind === 'visit').length;
            const comparison = mode === 'kd' ? ` K-D stablo je provjerilo ${kdChecks} od ${airports.length} aerodroma. Linearnom pretragom provjerava se svih ${airports.length}.`
                : ` Provjereno je svih ${airports.length} aerodroma.`;
            return [`Najbliži je aerodrom ${best.label}`, `Položaj je ${coordinates(best)}, a udaljenost je ${format.format(Math.sqrt(step.best.distanceSquared))}.${comparison}`];
        }
        const {airport, axis} = step.node;
        const bound = format.format(step.splitDistanceSquared);
        const best = format.format(step.best.distanceSquared);
        const prefix = `Kod čvora ${airport.label}, podjela je ${axis} = ${format.format(airport[axis])}. `;
        if (step.kind === 'prune') {
            const names = step.skipped.map(id => airports[id].label).join(', ');
            return ['Preskačemo drugu granu', `${prefix}${bound} > ${best}, pa ta grana ne može dati bliži aerodrom. Preskočeni su ${names}.`];
        }
        return ['Provjeravamo drugu granu', `${prefix}${bound} ≤ ${best}, pa u drugoj grani još može biti jednako blizu ili bliži aerodrom.`];
    }

    function update() {
        const shown = steps.slice(0, stepCount);
        const step = shown.at(-1);
        const best = step?.best;
        const skipped = new Set(shown.flatMap(item => item.skipped ?? []));
        const visited = new Set(shown.filter(item => item.kind === 'visit').map(item => item.airport.id));
        const active = step?.airport?.id ?? step?.node?.airport.id;
        for (const {airport, axis, element} of treeNodes) {
            const classes = ['node'];
            let status = 'neprovjeren';
            if (visited.has(airport.id)) { classes.push('visited'); status = 'provjeren'; }
            if (skipped.has(airport.id)) { classes.push('skipped'); status = 'preskočen'; }
            if (best?.airport.id === airport.id) { classes.push('best'); status = 'najbolji'; }
            if (active === airport.id) classes.push('active');
            element.className = classes.join(' ');
            element.setAttribute('aria-label', `Aerodrom ${airport.label}, ${status}${axis ? `, podjela po osi ${axis}` : ''}`);
        }
        drawEdges();
        const [title, detail] = summarizeStep(step);
        byId('step-label').textContent = `Korak ${stepCount} / ${steps.length}`;
        byId('step-title').textContent = title;
        byId('step-detail').textContent = detail;
        byId('checks').textContent = `${visited.size} / ${airports.length}`;
        byId('best').textContent = best ? best.airport.label : '—';
        byId('distance').textContent = best ? format.format(best.distanceSquared) : '—';
        controls.previous.disabled = stepCount === 0;
        controls.reset.disabled = stepCount === 0;
        controls.next.disabled = stepCount === steps.length;
        controls.play.textContent = timer !== null ? 'Pauza' : stepCount === steps.length ? 'Ponovi' : 'Pokreni';
        scene.render({airports, query, top, step, best, skipped, visited});
    }

    function stopPlayback() {
        clearInterval(timer);
        timer = null;
    }

    function setStep(count) {
        stepCount = Math.min(steps.length, Math.max(count, 0));
        if (stepCount === steps.length) stopPlayback();
        update();
        if (mode === 'kd' && treeScroll.scrollWidth > treeScroll.clientWidth) {
            const node = treeView.querySelector('.active') ?? treeNodes[0].element;
            const left = node.offsetLeft - treeScroll.scrollLeft;
            if (stepCount === 0 || left < 32 || left > treeScroll.clientWidth - 32) {
                treeScroll.scrollLeft = node.offsetLeft - treeScroll.clientWidth / 2;
            }
        }
    }

    function restart() {
        stopPlayback();
        steps = mode === 'kd' ? traceKd(tree, query) : traceLinear(airports, query);
        setStep(0);
    }

    function setQuery(x, y) {
        const round = value => Math.round(Math.max(0, Math.min(10, value)) * 10) / 10;
        query = {x: round(x), y: round(y)};
        for (const axis of ['x', 'y']) {
            sliders[axis].value = query[axis];
            byId(`display-${axis}`).textContent = format.format(query[axis]);
        }
        restart();
    }

    function shuffleScenario(event) {
        event.preventDefault();
        const scenario = randomScenario(airportCount.valueAsNumber);
        airports = scenario.airports;
        tree = buildTree(airports);
        layoutNodes();
        setQuery(scenario.query.x, scenario.query.y);
    }

    function setMode(value) {
        if (value === mode) return;
        mode = value;
        byId('mode-kd').setAttribute('aria-pressed', String(mode === 'kd'));
        byId('mode-linear').setAttribute('aria-pressed', String(mode === 'linear'));
        layoutNodes();
        restart();
    }

    function setView(fromTop) {
        top = fromTop;
        byId('view-3d').setAttribute('aria-pressed', String(!top));
        byId('view-top').setAttribute('aria-pressed', String(top));
        update();
    }

    controls.play.addEventListener('click', () => {
        if (timer !== null) { stopPlayback(); update(); return; }
        if (stepCount === steps.length) stepCount = 0;
        timer = setInterval(() => setStep(stepCount + 1), 1300);
        setStep(stepCount + 1);
    });
    controls.next.addEventListener('click', () => { stopPlayback(); setStep(stepCount + 1); });
    controls.previous.addEventListener('click', () => { stopPlayback(); setStep(stepCount - 1); });
    controls.reset.addEventListener('click', () => { stopPlayback(); setStep(0); });
    byId('simulation').addEventListener('simulation-hide', () => { stopPlayback(); update(); });
    byId('airport-scenario').addEventListener('submit', shuffleScenario);
    byId('mode-kd').addEventListener('click', () => setMode('kd'));
    byId('mode-linear').addEventListener('click', () => setMode('linear'));
    byId('view-3d').addEventListener('click', () => setView(false));
    byId('view-top').addEventListener('click', () => setView(true));
    for (const slider of Object.values(sliders)) {
        slider.addEventListener('input', () => setQuery(Number(sliders.x.value), Number(sliders.y.value)));
    }
    map.addEventListener('click', event => {
        const bounds = map.getBoundingClientRect();
        const point = scene.pointFromScreen(event.clientX - bounds.left, event.clientY - bounds.top);
        if (point && point.x >= 0 && point.x <= 10 && point.y >= 0 && point.y <= 10) setQuery(point.x, point.y);
    });
    new ResizeObserver(drawEdges).observe(treeView);
    layoutNodes();
    restart();
})();
