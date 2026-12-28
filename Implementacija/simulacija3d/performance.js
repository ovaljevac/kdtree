(() => {
    const bridge = window.chrome?.webview;
    if (!bridge) return;

    const byId = id => document.getElementById(id);
    const performancePanel = byId('performance');
    const simulationPanel = byId('simulation');
    const runButton = byId('run-performance');
    const cancelButton = byId('cancel-performance');
    const status = byId('perf-status');
    const distribution = byId('perf-distribution');
    const queryCount = byId('perf-queries');
    const stationCount = byId('perf-stations');
    const pipelineCount = byId('perf-pipeline');
    const customStations = byId('perf-custom-stations');
    const customQueries = byId('perf-custom-queries');
    const workerSelect = byId('perf-workers');
    const playButton = byId('play-performance');
    const replay = byId('perf-replay');
    const flightTime = byId('flight-time');
    const scene = createFlightScene(byId('perf-flight'));
    const number = new Intl.NumberFormat('bs-BA', {maximumFractionDigits: 0});
    const plurals = new Intl.PluralRules('bs-BA');
    const milliseconds = new Intl.NumberFormat('bs-BA', {minimumFractionDigits: 3, maximumFractionDigits: 3});
    const decimal = new Intl.NumberFormat('bs-BA', {minimumFractionDigits: 2, maximumFractionDigits: 2});
    const standardWorkers = [1, 2, 4];
    const pipelineRuns = new Map([['serial', 'Osnovna'], ['lv3', 'LV3'], ['lv34', 'LV3+LV4']]);
    const buildThreshold = 16384;
    const modes = {
        lv3: {queries: queryCount, header: 'distribution,n,queries,repeat,workers,query_ms,distance_checks',
            title: '3D poređenje obrade upita', unit: 'upita',
            method: 'Stablo je unaprijed izgrađeno. Mjeri se obrada blokova do 500.000 upita, uključujući pokretanje i čekanje niti.'},
        lv4: {header: 'distribution,n,station_seed,repeat,workers,build_ms,verified_queries',
            title: '3D poređenje izgradnje stabla', unit: 'stanica',
            method: 'Mjeri se cijeli konstruktor stabla. Isti skup stanica koristi se za svaki broj niti. Provjera upita slijedi poslije mjerenja.'},
        lv34: {queries: pipelineCount, header: 'distribution,n,queries,mode,build_workers,query_workers,build_ms,query_ms,distance_checks',
            title: '3D poređenje ukupnog vremena', unit: 'upita',
            method: 'Izvedbe grade K-D stablo za isti skup stanica i obrađuju iste upite u blokovima. Provjera rezultata i generisanje podataka odvijaju se izvan mjerenja.'}
    };
    const settings = {
        lv3: {stations: '10000', customStations: '10000', customQueries: '1000', workers: 'standard'},
        lv4: {stations: '10000000', customStations: '10000000', workers: 'standard'},
        lv34: {stations: '5000000', customStations: '5000000', customQueries: '30000000', workers: ''}
    };
    const measurements = new Map();
    let phase = 'lv34';
    let availableWorkers = 0;
    let busy = false;
    let lanes = [];
    let elapsed = 0;
    let longest = 0;
    let animation = null;

    function isPositiveInteger(value) {
        return Number.isSafeInteger(value) && value > 0;
    }

    function selectedCounts() {
        const queries = modes[phase].queries;
        return {
            stations: stationCount.value === 'custom' ? customStations.valueAsNumber : Number(stationCount.value),
            queries: queries ? (queries.value === 'custom' ? customQueries.valueAsNumber : Number(queries.value)) : 0
        };
    }

    function selectedWorkers() {
        if (phase === 'lv34') return workerSelect.value;
        if (workerSelect.value === 'standard') return standardWorkers.filter(count => count <= availableWorkers).join(',');
        return workerSelect.value === '1' ? '1' : `1,${workerSelect.value}`;
    }

    function measurementKey(mode, layout, stations, queries, workers) {
        return `${mode}/${layout}/${stations}/${queries}/${workers}`;
    }

    function scenarioKey() {
        const {stations, queries} = selectedCounts();
        return measurementKey(phase, distribution.value, stations, queries, selectedWorkers());
    }

    function updateWorkerOptions() {
        workerSelect.replaceChildren();
        if (!availableWorkers) return;
        const pipeline = phase === 'lv34';
        const standard = standardWorkers.filter(count => count <= availableWorkers);
        if (!pipeline && standard.length > 1) {
            workerSelect.add(new Option(`Standardno (${standard.join(' / ')})`, 'standard'));
        }
        for (let count = 1; count <= availableWorkers; count++) {
            const label = count === 1 ? 'Samo 1 nit' : pipeline ? `Do ${count} niti` : `1 i ${count} niti`;
            workerSelect.add(new Option(label, count));
        }
        const fallback = pipeline ? String(Math.min(4, availableWorkers)) : standard.length > 1 ? 'standard' : '1';
        workerSelect.value = settings[phase].workers;
        if (!workerSelect.value) workerSelect.value = fallback;
    }

    function showCustomInputs() {
        byId('perf-custom-stations-control').hidden = stationCount.value !== 'custom';
        byId('perf-custom-queries-control').hidden = modes[phase].queries?.value !== 'custom';
    }

    function formatTime(time, inSeconds = time >= 1000) {
        return `${milliseconds.format(inSeconds ? time / 1000 : time)} ${inSeconds ? 's' : 'ms'}`;
    }

    function formatCount(count, isBuild) {
        const form = plurals.select(count);
        const noun = isBuild ? (form === 'few' ? 'stanice' : 'stanica') : (form === 'one' ? 'upit' : 'upita');
        return `${number.format(count)} ${noun}`;
    }

    function setView(showPerformance) {
        if (showPerformance) simulationPanel.dispatchEvent(new Event('simulation-hide'));
        else pauseFlight();
        performancePanel.hidden = !showPerformance;
        simulationPanel.hidden = showPerformance;
        byId('show-performance').setAttribute('aria-pressed', String(showPerformance));
        byId('show-demo').setAttribute('aria-pressed', String(!showPerformance));
    }

    function setStatus(message, error = false) {
        status.textContent = message;
        status.toggleAttribute('data-error', error);
    }

    function setBusy(value) {
        busy = value;
        runButton.disabled = value || !availableWorkers;
        byId('show-demo').disabled = value;
        playButton.disabled = value;
        for (const control of [distribution, queryCount, stationCount, pipelineCount, customStations, customQueries]) {
            control.disabled = value;
        }
        workerSelect.disabled = value || !availableWorkers;
        for (const key of Object.keys(modes)) byId(`perf-${key}`).disabled = value;
        cancelButton.hidden = !value;
        cancelButton.disabled = false;
        runButton.textContent = value ? 'Mjerenje je u toku…' : 'Pokreni mjerenje';
    }

    function parsePipeline(lines) {
        const scenarios = new Map();
        for (const line of lines) {
            const fields = line.split(',');
            const [layout, n, count, key, build, query, buildMs, queryMs, distanceChecks] = fields;
            const [stations, size, checks, buildWorkers, queryWorkers] = [n, count, distanceChecks, build, query].map(Number);
            const buildTime = Number(buildMs);
            const queryTime = Number(queryMs);
            if (fields.length !== 9 || !pipelineRuns.has(key) || !['uniform', 'clustered'].includes(layout) ||
                ![stations, size, checks, buildWorkers, queryWorkers].every(isPositiveInteger) ||
                ![buildTime, queryTime, buildTime + queryTime].every(value => Number.isFinite(value) && value > 0)) {
                throw new Error('Invalid pipeline row');
            }
            const keyWithoutWorkers = measurementKey('lv34', layout, stations, size, '');
            if (!scenarios.has(keyWithoutWorkers)) scenarios.set(keyWithoutWorkers, {layout, stations, size, checks, runs: new Map()});
            const scenario = scenarios.get(keyWithoutWorkers);
            if (scenario.checks !== checks || scenario.runs.has(key)) {
                throw new Error('Inconsistent pipeline comparison');
            }
            scenario.runs.set(key, {buildWorkers, queryWorkers, buildTime, queryTime, time: buildTime + queryTime});
        }
        if (scenarios.size === 0) throw new Error('Empty pipeline comparison');
        return new Map([...scenarios.values()].map(scenario => {
            const {runs, layout, stations, size} = scenario;
            const serial = runs.get('serial');
            const queries = runs.get('lv3');
            const combined = runs.get('lv34');
            const workers = queries?.queryWorkers ?? 1;
            if (serial?.buildWorkers !== 1 || serial?.queryWorkers !== 1 ||
                (workers === 1 ? runs.size !== 1 : runs.size !== 3 || queries.buildWorkers !== 1 ||
                    combined?.buildWorkers !== workers || combined?.queryWorkers !== workers)) {
                throw new Error('Incomplete pipeline comparison');
            }
            return [measurementKey('lv34', layout, stations, size, workers), scenario];
        }));
    }

    function parseMeasurements(csv, measuredPhase) {
        const [header, ...lines] = csv.trim().split(/\r?\n/);
        const mode = modes[measuredPhase];
        if (header !== mode.header) throw new Error('Unexpected benchmark header');
        if (measuredPhase === 'lv34') return parsePipeline(lines);
        const scenarios = new Map();
        for (const line of lines) {
            const [layout, ...values] = line.split(',');
            const [stations, input, repeat, workers, time, checks] = values.map(Number);
            const isBuild = measuredPhase === 'lv4';
            const size = isBuild ? stations : input;
            if (values.length !== 6 || !['uniform', 'clustered'].includes(layout) ||
                ![stations, input, repeat, checks, workers].every(isPositiveInteger) ||
                !Number.isFinite(time) || time <= 0) throw new Error('Invalid benchmark row');
            const queries = isBuild ? 0 : input;
            const key = measurementKey(measuredPhase, layout, stations, queries, '');
            if (!scenarios.has(key)) scenarios.set(key, {layout, stations, size, queries, checks, samples: new Map()});
            const scenario = scenarios.get(key);
            if (scenario.stations !== stations || scenario.checks !== checks) throw new Error();
            if (!scenario.samples.has(workers)) scenario.samples.set(workers, new Map());
            const samples = scenario.samples.get(workers);
            const trial = isBuild ? `${input}/${repeat}` : String(repeat);
            if (samples.has(trial)) throw new Error('Duplicate trial');
            samples.set(trial, time);
        }
        if (scenarios.size === 0) throw new Error();
        return new Map([...scenarios.values()].map(scenario => {
            const {samples, layout, stations, queries} = scenario;
            const serial = samples.get(1);
            if (!serial || samples.size > 3) throw new Error('Missing baseline');
            for (const current of samples.values()) {
                if (current.size !== serial.size ||
                    [...serial.keys()].some(repeat => !current.has(repeat))) throw new Error();
            }
            const workers = [...samples.keys()].sort((a, b) => a - b);
            return [measurementKey(measuredPhase, layout, stations, queries, workers.join(',')), {...scenario, workers}];
        }));
    }

    function median(samples) {
        const sorted = [...samples.values()].sort((a, b) => a - b);
        const middle = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    }

    function textElement(tag, className, text) {
        const element = document.createElement(tag);
        element.className = className;
        element.textContent = text;
        return element;
    }

    function drawComparison(times, ratios, isBuild) {
        const chart = byId('perf-comparison');
        chart.classList.remove('pipeline');
        chart.replaceChildren();
        const headings = textElement('div', 'comparison-row comparison-head', '');
        for (const name of [isBuild ? 'Budžet niti' : 'Izvedba', 'Vrijeme', 'Ubrzanje']) headings.append(textElement('span', '', name));
        chart.append(headings);
        for (const [workers, time] of times) {
            const row = textElement('div', 'comparison-row', '');
            const name = workers === 1 ? 'Sekvencijalno · 1 nit' : isBuild ? `Do ${workers} niti` : `Paralelno · ${workers} niti`;
            row.append(textElement('span', workers === 1 ? 'comparison-name serial' : 'comparison-name', name));
            row.append(textElement('span', 'comparison-value', formatTime(time, times.get(1) >= 1000)));
            const ratio = ratios.get(workers);
            const ratioStyle = workers === 1 ? '' : ratio > 1 ? ' speedup' : ratio < 1 ? ' slowdown' : '';
            row.append(textElement('span', `comparison-ratio${ratioStyle}`, `${decimal.format(ratio)}×`));
            chart.append(row);
        }
    }

    function drawPipeline(scenario) {
        const chart = byId('perf-comparison');
        chart.classList.add('pipeline');
        chart.replaceChildren();
        const headings = textElement('div', 'comparison-row comparison-head', '');
        for (const name of ['Izvedba', 'Izgradnja', 'Upiti', 'Ukupno', 'Omjer']) {
            headings.append(textElement('span', '', name));
        }
        chart.append(headings);

        const baseline = scenario.runs.get('serial').time;
        const ordered = [...pipelineRuns].filter(([key]) => scenario.runs.has(key))
            .map(([key, name]) => [key, name, scenario.runs.get(key)]);
        const [, best, bestRun] = ordered.reduce((winner, current) => current[2].time < winner[2].time ? current : winner);
        const compared = scenario.runs.get('lv3');
        const combined = scenario.runs.get('lv34');
        for (const [key, label, run] of ordered) {
            const row = textElement('div', 'comparison-row', '');
            const style = key === 'serial' ? ' serial' : key === 'lv34' ? ' combined' : '';
            const name = textElement('span', `comparison-name${style}`, label);
            name.append(textElement('span', 'thread-counts', `${run.buildWorkers} + ${run.queryWorkers} niti`));
            row.append(name,
                textElement('span', 'comparison-value', formatTime(run.buildTime, true)),
                textElement('span', 'comparison-value', formatTime(run.queryTime, true)),
                textElement('span', 'comparison-value comparison-total', formatTime(run.time, true)),
                textElement('span', `comparison-ratio${key === 'serial' ? '' : run.time < baseline ? ' speedup' : ' slowdown'}`,
                    `${decimal.format(baseline / run.time)}×`));
            chart.append(row);
        }
        byId('perf-statistic').textContent = 'Jedno mjerenje po izvedbi';
        byId('perf-fastest').textContent = best;
        byId('perf-insight').textContent = combined ? `${decimal.format(baseline / bestRun.time)}× u odnosu na osnovnu izvedbu.`
            : 'Jedna nit za izgradnju i jedna za upite.';
        byId('perf-check-label').textContent = 'Provjere udaljenosti';
        byId('perf-checks').textContent = `${number.format(scenario.checks)} po izvedbi`;
        if (combined) {
            const savedBuild = compared.buildTime - combined.buildTime;
            byId('perf-throughput-label').textContent = 'LV4 · Razlika u izgradnji';
            byId('perf-throughput').textContent = `${formatTime(Math.abs(savedBuild), true)} ${savedBuild >= 0 ? 'kraće' : 'duže'} nego u LV3`;
        } else {
            byId('perf-throughput-label').textContent = 'Protok obrade upita';
            byId('perf-throughput').textContent = `${number.format(scenario.size * 1000 / bestRun.queryTime)} upita/s`;
        }
        byId('perf-verified').hidden = !combined;
        byId('perf-flight-note').textContent = 'Avioni čekaju izgradnju svog stabla, zatim lete tokom obrade upita. Sva vremena u sekundama prikazana su na skali 1:1.';
        byId('perf-method').textContent = modes.lv34.method + ' Brojevi niti u tabeli označavaju izgradnju + obradu upita.' +
            (combined && scenario.stations < buildThreshold ? ' Ispod 16.384 stanice svako stablo gradi jedna nit.' : '');
        elapsed = 0;
        longest = Math.max(...ordered.map(([, , run]) => run.time));
        lanes = ordered.map(([key, name, run]) => ({
            name, buildTime: run.buildTime, time: run.time, timeLabel: formatTime(run.time, true),
            color: key === 'lv34' ? '#6de3c3' : undefined
        }));
    }

    function drawFlight() {
        if (lanes.length === 0) return;
        scene.renderFlights({lanes, elapsed, build: phase === 'lv4'});
        flightTime.textContent = `${formatTime(elapsed, longest >= 1000)} / ${formatTime(longest)}`;
        playButton.textContent = animation !== null ? 'Pauza' : elapsed >= longest ? 'Ponovi 3D poređenje'
            : elapsed > 0 ? 'Nastavi' : 'Pokreni 3D poređenje';
    }

    function pauseFlight() {
        if (animation !== null) cancelAnimationFrame(animation);
        animation = null;
        drawFlight();
    }

    function startFlight() {
        if (animation !== null || !longest) return;
        if (elapsed >= longest) elapsed = 0;
        const factor = phase === 'lv4' ? Number(replay.value) : 1;
        const start = performance.now() - elapsed * factor;
        const advance = now => {
            elapsed = Math.min(longest, Math.max(elapsed, (now - start) / factor));
            animation = elapsed < longest ? requestAnimationFrame(advance) : null;
            drawFlight();
        };
        animation = requestAnimationFrame(advance);
        drawFlight();
    }

    function render() {
        const {stations, queries} = selectedCounts();
        const isBuild = phase === 'lv4';
        const valid = isPositiveInteger(stations) && (isBuild || isPositiveInteger(queries));
        const scenario = measurements.get(scenarioKey());
        pauseFlight();
        runButton.disabled = busy || !availableWorkers || !valid;
        byId('perf-results').hidden = !scenario;
        byId('perf-method').hidden = !scenario;
        if (!scenario) {
            lanes = [];
            longest = 0;
            if (!availableWorkers) setStatus('Učitavanje rezultata…');
            else if (!valid) setStatus('Unesi pozitivan cijeli broj za odabrana polja.', true);
            else setStatus('Pokreni mjerenje za ovaj scenario.');
            return;
        }
        const stationsLabel = formatCount(scenario.stations, true);
        byId('perf-scenario').textContent = isBuild ? stationsLabel : `${stationsLabel} · ${formatCount(scenario.size, false)}`;
        setStatus(scenario.fresh ? 'Mjerenje završeno' : `Sačuvano mjerenje ${phase === 'lv34' ? 'LV3+LV4' : phase.toUpperCase()}`);
        if (phase === 'lv34') {
            drawPipeline(scenario);
            drawFlight();
            return;
        }
        const serial = scenario.samples.get(1);
        const times = new Map(scenario.workers.map(workers => [workers, median(scenario.samples.get(workers))]));
        const baseline = times.get(1);
        const ratios = new Map(scenario.workers.map(workers => [workers, isBuild
            ? median([...serial].map(([trial, time]) => time / scenario.samples.get(workers).get(trial)))
            : baseline / times.get(workers)]));
        const [fastestWorkers, fastestTime] = [...times].reduce((best, next) => next[1] < best[1] ? next : best);
        const repetitions = serial.size;
        const belowThreshold = isBuild && scenario.stations < buildThreshold;
        byId('perf-statistic').textContent = repetitions > 1 ? `Medijana od ${repetitions} mjerenja` : 'Jedno mjerenje';
        byId('perf-fastest').textContent = belowThreshold ? '1 aktivna nit' : fastestWorkers === 1 ? '1 nit' : `${fastestWorkers} niti`;
        byId('perf-insight').textContent = belowThreshold ? 'Ispod praga od 16.384 stanice sve izvedbe rade na jednoj niti.'
            : fastestWorkers === 1 ? 'Sekvencijalna izvedba ima najkraće izmjereno vrijeme.'
            : `${decimal.format(ratios.get(fastestWorkers))}× u odnosu na jednu nit.`;
        byId('perf-check-label').textContent = isBuild ? 'Provjera stabla' : 'Provjere udaljenosti';
        byId('perf-checks').textContent = `${number.format(scenario.checks)} ${isBuild ? 'upita po izgradnji' : 'po grupi upita'}`;
        byId('perf-verified').hidden = !isBuild && scenario.workers.length === 1;
        byId('perf-throughput-label').textContent = 'Protok najbrže izvedbe';
        byId('perf-throughput').textContent = `${number.format(scenario.size * 1000 / fastestTime)} ${modes[phase].unit}/s`;
        drawComparison(times, ratios, isBuild);
        elapsed = 0;
        longest = Math.max(...times.values());
        lanes = [...times].map(([workers, time]) => ({
            name: workers === 1 ? '1 nit' : `${isBuild ? 'Do ' : ''}${workers} niti`,
            parallel: isBuild && !belowThreshold && workers > 1, time, timeLabel: formatTime(time, longest >= 1000)
        }));
        byId('perf-flight-note').textContent = isBuild
            ? 'Animacija shematski prikazuje podjelu na lijevo i desno podstablo. Završetak odgovara izmjerenom vremenu pri skali 1:1.'
            : longest < 16
            ? 'Vremena su kraća od jednog kadra animacije. Izmjerena vremena su prikazana uz piste.'
            : 'Trajanje svakog leta jednako je izmjerenom vremenu obrade. Grupe aviona predstavljaju upite.';
        byId('perf-method').textContent = modes[phase].method + (isBuild ? ' Ubrzanje je medijana uparenih omjera T₁/Tₚ.' : '');
        drawFlight();
    }

    function selectPhase(next) {
        pauseFlight();
        phase = next;
        const isBuild = phase === 'lv4';
        for (const key of Object.keys(modes)) byId(`perf-${key}`).setAttribute('aria-pressed', String(phase === key));
        byId('perf-queries-control').hidden = phase !== 'lv3';
        byId('perf-pipeline-control').hidden = phase !== 'lv34';
        byId('perf-replay-control').hidden = !isBuild;
        stationCount.value = settings[phase].stations;
        customStations.value = settings[phase].customStations;
        customQueries.value = settings[phase].customQueries ?? '';
        showCustomInputs();
        updateWorkerOptions();
        byId('perf-chart-title').textContent = modes[phase].title;
        render();
    }

    byId('app-nav').hidden = false;
    setView(true);
    selectPhase(phase);
    byId('show-performance').addEventListener('click', () => setView(true));
    byId('show-demo').addEventListener('click', () => setView(false));
    for (const key of Object.keys(modes)) byId(`perf-${key}`).addEventListener('click', () => selectPhase(key));
    distribution.addEventListener('change', render);
    for (const select of [queryCount, pipelineCount]) {
        select.addEventListener('change', () => {
            showCustomInputs();
            if (select.value === 'custom') customQueries.focus();
            render();
        });
    }
    stationCount.addEventListener('change', () => {
        settings[phase].stations = stationCount.value;
        showCustomInputs();
        if (stationCount.value === 'custom') customStations.focus();
        if (phase === 'lv4' && selectedCounts().stations >= 5000000) replay.value = '1';
        render();
    });
    customStations.addEventListener('input', () => {
        settings[phase].customStations = customStations.value;
        if (phase === 'lv4' && selectedCounts().stations >= 5000000) replay.value = '1';
        render();
    });
    customQueries.addEventListener('input', () => {
        settings[phase].customQueries = customQueries.value;
        render();
    });
    workerSelect.addEventListener('change', () => {
        settings[phase].workers = workerSelect.value;
        render();
    });
    replay.addEventListener('change', pauseFlight);
    playButton.addEventListener('click', () => { if (animation !== null) pauseFlight(); else startFlight(); });
    runButton.addEventListener('click', () => {
        if (runButton.disabled) return;
        pauseFlight();
        setBusy(true);
        const {stations, queries} = selectedCounts();
        setStatus(`Mjerenje za ${formatCount(queries || stations, phase === 'lv4')}…`);
        bridge.postMessage(`run-benchmark|${phase}|${distribution.value}|${stations}|${queries}|${selectedWorkers()}`);
    });
    cancelButton.addEventListener('click', () => {
        cancelButton.disabled = true;
        setStatus('Prekid mjerenja…');
        bridge.postMessage('cancel-benchmark');
    });

    bridge.addEventListener('message', event => {
        if (typeof event.data !== 'string') return;
        const separator = event.data.indexOf('\n');
        if (separator === -1) return;
        const type = event.data.slice(0, separator);
        const payload = event.data.slice(separator + 1);
        if (type === 'benchmark-capabilities') {
            availableWorkers = Number(payload);
            byId('perf-workers-label').textContent = `Broj niti (do ${number.format(availableWorkers)})`;
            updateWorkerOptions();
            workerSelect.disabled = !availableWorkers;
            render();
            return;
        }
        if (type === 'benchmark-cancelled') {
            setBusy(false);
            render();
            setStatus('Mjerenje prekinuto.');
            return;
        }
        if (type === 'benchmark-progress' && busy) {
            const [step, done, total] = payload.split(' ');
            if (step === 'build') setStatus(`Izgrađeno ${done} od ${total} stabala…`);
            if (step === 'queries') setStatus(`Provjereno ${number.format(Number(done))} od ${number.format(Number(total))} upita…`);
            if (step === 'cancel-error') {
                cancelButton.disabled = false;
                setStatus('Mjerenje je još u toku.', true);
            }
            return;
        }
        if (type === 'benchmark-error') {
            setBusy(false);
            setStatus(payload, true);
            return;
        }
        const match = /^benchmark-(result|saved)-(lv3|lv4|lv34)$/.exec(type);
        if (!match) return;
        const [, kind, measuredPhase] = match;
        const fresh = kind === 'result';
        try {
            if (payload) {
                const parsed = parseMeasurements(payload, measuredPhase);
                if (fresh && (parsed.size !== 1 || !parsed.has(scenarioKey()))) throw new Error('Unexpected scenario');
                for (const [key, scenario] of parsed) {
                    if (fresh || !measurements.get(key)?.fresh) measurements.set(key, {...scenario, fresh});
                }
            } else if (fresh) throw new Error('Empty benchmark result');
            if (phase === measuredPhase && (!busy || fresh)) render();
        } catch {
            setStatus('Format mjerenja nije ispravan.', true);
        } finally {
            if (fresh) setBusy(false);
        }
        if (fresh && !status.hasAttribute('data-error') &&
            !matchMedia('(prefers-reduced-motion: reduce)').matches) startFlight();
    });
    bridge.postMessage('read-benchmark');
})();
