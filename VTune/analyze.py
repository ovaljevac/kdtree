"""Calculate medians and paired speedups, then render report-ready figures."""
import csv
from pathlib import Path
from statistics import median
import subprocess

from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

ROOT = Path(__file__).resolve().parent
GRAPHS = ROOT / 'graphs'
GRAPHS.mkdir(exist_ok=True)
THREADS = (1, 2, 4, 8)
LAYOUTS = {'uniform': 'Uniformni aerodromi', 'clustered': 'Grupisani aerodromi'}
MODES = {'serial': 'Sekvencijalno', 'lv3': 'Paralelni upiti', 'lv34': 'Paralelna izgradnja i upiti'}
COLORS = {'serial': '#50637A', 'lv3': '#0867AF', 'lv34': '#008477', 'build': '#BE5A1A'}
INK = '#14283B'
MUTED = '#4D6277'
for name, file in [('Regular', 'segoeui.ttf'), ('Bold', 'segoeuib.ttf')]:
    pdfmetrics.registerFont(TTFont(name, 'C:/Windows/Fonts/' + file))


def read_data():
    with (ROOT / 'measurements.csv').open(encoding='utf8') as f:
        rows = list(csv.DictReader(f))
    assert len(rows) == 100
    summary = {}
    for layout in LAYOUTS:
        data = [r for r in rows if r['distribution'] == layout]
        assert len({r['distance_checks'] for r in data}) == 1
        for n in THREADS:
            group = [r for r in data if int(r['requested_threads']) == n]
            runs = {m: {int(r['repeat']): r for r in group if r['mode'] == m} for m in MODES}
            assert len(group) == (5 if n == 1 else 15)
            for mode, records in runs.items():
                if not records:
                    continue
                assert set(records) == set(range(1, 6))
                def values(key):
                    return [float(r[key]) for r in records.values()]
                totals = values('total_ms')
                ratios = [float(runs['serial'][i]['total_ms']) / float(r['total_ms'])
                          for i, r in records.items()]
                build_ratios = [float(runs['serial'][i]['build_ms']) / float(r['build_ms'])
                                for i, r in records.items()]
                query_ratios = [float(runs['serial'][i]['query_ms']) / float(r['query_ms'])
                                for i, r in records.items()]
                summary[layout, n, mode] = dict(
                    distribution=layout, threads=n, mode=mode, samples=len(totals),
                    build_ms=median(values('build_ms')), query_ms=median(values('query_ms')),
                    total_ms=median(totals), min_ms=min(totals), max_ms=max(totals),
                    speedup=median(ratios), min_speedup=min(ratios), max_speedup=max(ratios),
                    build_speedup=median(build_ratios), query_speedup=median(query_ratios),
                    queries_per_second=5e9 / median(values('query_ms')),
                    distance_checks=records[1]['distance_checks'])
    with (ROOT / 'summary.csv').open('w', newline='', encoding='utf8') as f:
        writer = csv.DictWriter(f, fieldnames=list(next(iter(summary.values()))))
        writer.writeheader()
        writer.writerows(summary.values())
    return summary


def label(x, y, value, size=12, color=INK, bold=False, align='left'):
    page.setFont('Bold' if bold else 'Regular', size)
    page.setFillColor(HexColor(color))
    fn = {'left':page.drawString, 'center':page.drawCentredString, 'right':page.drawRightString}
    fn[align](x, y, value)


def line(x, y, x2, y2, color='#D5DEE7', width=1):
    page.setStrokeColor(HexColor(color))
    page.setLineWidth(width)
    page.line(x, y, x2, y2)


def dot(x, y, color, radius=4):
    page.setFillColor(HexColor(color))
    page.circle(x, y, radius, fill=1, stroke=0)


def number(value, digits=2):
    return f'{value:.{digits}f}'.replace('.', ',')


def create(name, title, subtitle, legend, foot):
    global page
    page = canvas.Canvas(str(GRAPHS / (name + '.pdf')), pagesize=(960, 510))
    page.setTitle(title)
    label(35, 464, title, 25, INK, True)
    label(36, 435, subtitle, 14, MUTED)
    x = 41
    for color, text in legend:
        dot(x, 405, COLORS[color], 5)
        label(x + 12, 400, text, 13, INK, True)
        x += pdfmetrics.stringWidth(text, 'Bold', 13) + 47
    line(35, 51, 925, 51)
    label(35, 26, foot, 12, MUTED)


def save(name):
    page.save()
    subprocess.run(['pdftoppm', '-singlefile', '-r', '180', '-png',
                    str(GRAPHS / (name + '.pdf')), str(GRAPHS / name)], check=True)


def axis(x, title, ticks, unit, maximum):
    label(x, 359, title, 16, INK, True)
    label(x+410, 359, unit, 12, MUTED, False, 'right')
    for val in ticks:
        y = 101 + 224 * val / maximum
        label(x+35, y-4, number(val, 0), 11, MUTED, False, 'right')
        line(x+44, y, x+410, y)
    for i, n in enumerate(THREADS):
        label(x+90+i*94, 79, str(n), 12, INK, True, 'center')
    label(x+231, 61, 'Broj niti', 11, MUTED, False, 'center')


def compare(name, speed):
    title = 'Ubrzanje u odnosu na jednu nit' if speed else 'Ukupno vrijeme izgradnje i obrade upita'
    create(name, title, SUBTITLE, list(MODES.items()),
           'Prikazana je medijana uparenih omjera vremena. Crtice označavaju raspon pet mjerenja. Vrijednosti iznad 1× znače bržu obradu.' if speed else
           'Za svako pokretanje sabrana su vremena izgradnje i upita. Stubovi prikazuju medijane, a crtice raspon pet mjerenja.')
    for j, (layout, title) in enumerate(LAYOUTS.items()):
        x = 35 + j*470
        maximum = 6 if speed else (5 if j == 0 else 10)
        largest = max(r['max_speedup'] if speed else r['max_ms']/1000 for r in DATA.values()
                      if r['distribution']==layout and (r['mode']!='serial' or r['threads']==1))
        if largest > maximum:
            maximum = int(largest) + 1
        axis(x, title, range(0, maximum+1, 1 if maximum < 10 else 2), 'Ubrzanje (×)' if speed else 'Vrijeme (s)', maximum)
        if speed:
            line(x+44, 101+224/maximum, x+410, 101+224/maximum, COLORS['serial'], 1.6)
        for i,n in enumerate(THREADS):
            modes = ['serial'] if n == 1 else ['lv3','lv34']
            for k, mode in enumerate(modes):
                record = DATA[layout,n,mode]
                value = record['speedup'] if speed else record['total_ms']/1000
                lower = record['min_speedup'] if speed else record['min_ms']/1000
                upper = record['max_speedup'] if speed else record['max_ms']/1000
                cx = x + 90 + i*94 + (0 if n==1 else 38*k-19)
                h = 224*value/maximum
                page.setFillColor(HexColor(COLORS[mode]))
                page.rect(cx-15, 101, 30, h, fill=1, stroke=0)
                low, high = 101+224*lower/maximum, 101+224*upper/maximum
                line(cx, low, cx, high, INK, 1.1)
                for y in [low,high]:
                    line(cx-4, y, cx+4, y, INK, 1.1)
                label(cx, high+6, number(value), 10.5, INK, True, 'center')
    save(name)


def phases(layout):
    name = '03_faze_' + layout
    create(name, 'Vrijeme po fazama  ·  ' + LAYOUTS[layout], SUBTITLE,
           [('build','Izgradnja stabla'),('lv34','Obrada upita')],
           'Svaki grafikon ima vlastitu skalu. Izgradnja uključuje validaciju i kopiranje aerodroma. Upiti se obrađuju u blokovima od 500.000.')
    for j, (field, title, color) in enumerate([('build_ms','Izgradnja stabla','build'),('query_ms','Obrada upita','lv34')]):
        x = 35 + j*470
        maximum = 200 if j==0 else (5 if layout=='uniform' else 10)
        step = 40 if j==0 else maximum//5
        axis(x, title, range(0, maximum+1, step), 'Vrijeme (ms)' if j==0 else 'Vrijeme (s)', maximum)
        prev = None
        for i,n in enumerate(THREADS):
            rec = DATA[layout,n,'serial' if n==1 else 'lv34']
            value = rec[field] / (1 if j==0 else 1000)
            cx, cy = x+90+i*94, 101+224*value/maximum
            if prev:
                line(*prev, cx, cy, COLORS[color], 2.8)
            dot(cx,cy,COLORS[color],5)
            label(cx,cy+12,number(value,1 if j==0 else 2),12,INK,True,'center')
            prev = (cx,cy)
    save(name)


def scaling(throughput):
    name = '06_brzina_upita' if throughput else '05_pad_vremena'
    title = 'Koliko upita program obradi u sekundi?' if throughput else 'Kako se skraćuje vrijeme izvršavanja?'
    unit = 'Miliona upita u sekundi' if throughput else 'Ukupno vrijeme u sekundama'
    colors = {'uniform': COLORS['lv3'], 'clustered': COLORS['build']}
    maximum = 8 if throughput else 10
    global page
    page = canvas.Canvas(str(GRAPHS / (name + '.pdf')), pagesize=(960, 510))
    page.setTitle(title)
    label(40, 463, title, 26, INK, True)
    label(41, 434, SUBTITLE, 14, MUTED)
    label(41, 391, unit, 15, INK, True)
    for tick in range(0, maximum+1, 2):
        y = 103 + 252 * tick / maximum
        line(85, y, 700, y)
        label(70, y-5, str(tick), 13, MUTED, False, 'right')
    for i, n in enumerate(THREADS):
        label(125 + i*180, 78, str(n), 15, INK, True, 'center')
    label(395, 56, 'Broj niti', 13, MUTED, False, 'center')
    for layout, description in LAYOUTS.items():
        values = []
        for n in THREADS:
            record = DATA[layout, n, 'serial' if n == 1 else 'lv34']
            values.append(record['queries_per_second']/1e6 if throughput else record['total_ms']/1000)
        color = colors[layout]
        points = [(125+i*180, 103+252*value/maximum) for i, value in enumerate(values)]
        for first, second in zip(points, points[1:]):
            line(*first, *second, color, 3.5)
        for i, ((x, y), value) in enumerate(zip(points, values)):
            dot(x, y, color, 6)
            suffix = ' mil.' if throughput else ' s'
            below = not throughput and layout == 'uniform' and i in (2, 3)
            label(x, y-17 if below else y+14, number(value)+suffix, 14, color, True, 'center')
        end_x, end_y = points[-1]
        if not throughput and layout == 'clustered':
            end_y += 26
            line(end_x+8, points[-1][1], end_x+33, end_y, color, 1.2)
        label(end_x+42, end_y+6, description, 15, color, True)
        change = (number(values[-1]/values[0], 1) + '× više upita/s' if throughput else
                  number(100*(1-values[-1]/values[0]), 1) + '% kraće vrijeme')
        label(end_x+42, end_y-14, change, 13, INK)
    line(40, 44, 920, 44)
    foot = ('Brzina je broj upita podijeljen medijanom vremena obrade nad već izgrađenim stablom.' if throughput else
            'Ukupno vrijeme uključuje izgradnju stabla i obradu upita. Obje faze koriste odabrani broj niti.')
    label(40, 19, foot, 12, MUTED)
    save(name)


def vtune_times():
    name = '04_vtune'
    create(name, 'Vrijeme izvršavanja uz aktivan Intel VTune',
           'Hotspots  ·  500.000 uniformno raspoređenih aerodroma  ·  5 miliona upita  ·  Intel Core i3-10100F',
           [('build','Izgradnja stabla'), ('lv3','Obrada upita')],
           'Vremena iz C++ programa tokom profiliranja. Izgradnja je medijana devet mjerenja po broju niti. Obrada upita mjerena je jednom.')
    for j, (file, key, title, color) in enumerate([
        ('build', 'build_ms', 'Izgradnja stabla', 'build'),
        ('queries', 'query_ms', 'Obrada upita', 'lv3')
    ]):
        with (ROOT / 'reports' / (file + '_1_2_4_8.csv')).open(encoding='utf8') as f:
            rows = list(csv.DictReader(f))
        x = 35 + j*470
        maximum = 200 if j==0 else 5
        axis(x, title, range(0, maximum+1, maximum//5), 'Vrijeme (ms)' if j==0 else 'Vrijeme (s)', maximum)
        for i,n in enumerate(THREADS):
            samples = [float(r[key]) for r in rows if int(r['workers'])==n]
            assert len(samples) == (9 if j==0 else 1)
            value = median(samples) / (1 if j==0 else 1000)
            cx, h = x+90+i*94, 224*value/maximum
            page.setFillColor(HexColor(COLORS[color]))
            page.rect(cx-22, 101, 44, h, fill=1, stroke=0)
            label(cx, 110+h, number(value, 1 if j==0 else 3), 12, INK, True, 'center')
    save(name)


if __name__ == '__main__':
    DATA = read_data()
    SUBTITLE = '500.000 aerodroma  ·  5 miliona upita  ·  5 ponavljanja po konfiguraciji  ·  Intel Core i3-10100F'
    compare('01_ukupno_vrijeme',False)
    compare('02_ubrzanje',True)
    for layout in LAYOUTS:
        phases(layout)
    vtune_times()
    scaling(False)
    scaling(True)
