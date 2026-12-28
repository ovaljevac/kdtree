# Paralelna izgradnja i pretraga K-D stabla za pronalaženje najbližeg aerodroma

Omer Valjevac, Hamza Hadžić i Ibrahim Tabaković · Elektrotehnički fakultet Univerziteta u Sarajevu

[Izvještaj](Izvjestaj_KD_stabla.pdf) · [Prezentacija](Prezentacije/LV3_LV4_KD_stablo.pptx) · [VTune analiza](VTune/README.md) · [Izvorni kod](Implementacija/src/kd_tree.hpp)

## Podaci i rezultati

[OurAirports](https://ourairports.com/data/) objavljuje podatke o aerodromima u javnom domenu. [Skup za mjerenje](Implementacija/data/airports.csv) sadrži 48.064 različite lokacije malih, srednjih i velikih aerodroma iz kopije preuzete 28. decembra 2026. Za svaku ponovljenu koordinatu zadržali smo najmanji ID. Zapisi čiji je ID djeljiv s pet daju 9.599 upita, a preostalih 38.465 aerodroma ulazi u indeks.

[Program za mjerenje](Implementacija/src/benchmark_airports.cpp) pretvara geografsku širinu i dužinu u tri koordinate na sferi. Poredi najbliže aerodrome po dužini tetive, a udaljenosti prikazuje u kilometrima duž luka. Svih 9.599 upita vratilo je isti rezultat kao linearna pretraga. [Rezultati po upitu](Implementacija/results/airports_validation.csv)

| Niti | Izgradnja (ms) | Upiti (ms) | Ukupno (ms) | Miliona upita/s |
|---:|---:|---:|---:|---:|
| 1 | 10,831 | 3,824 | 14,716 | 2,51 |
| 2 | 8,571 | 2,177 | 10,746 | 4,41 |
| 4 | 7,856 | 1,408 | 9,271 | 6,82 |
| 8 | 7,832 | 1,387 | 9,379 | 6,92 |

Medijane 11 rundi na Intel Core i3-10100F. Ukupno vrijeme je medijana zbirova jedne izgradnje i jedne grupe upita u svakoj rundi. [Sva mjerenja](Implementacija/results/airports_benchmark.csv) · [Sažetak](Implementacija/results/airports_summary.csv)

## Pokretanje

U PowerShellu iz glavnog direktorija uz g++ s podrškom za C++17 pokreni

~~~
./Implementacija/run.ps1 test
./Implementacija/run.ps1 airports
~~~

Druga komanda provjerava rezultate i obnavlja pojedinačna mjerenja. Za novi sažetak pokreni `python ./Implementacija/summarize_airports.py`. Za ponovno profiliranje koristi [upute za VTune](VTune/README.md).

## Windows aplikacija

Pokreni `Aplikacija/Pokreni aplikaciju.cmd` uz instaliran Microsoft Edge WebView2 Runtime. Za prijenos na drugi računar kopiraj cijeli folder `Aplikacija`. Za ponovno prevođenje koristi `./Implementacija/simulacija3d/desktop/build.ps1`.

Kartica **3D demonstracija** prikazuje korake pretrage u ravni. Klikom na kartu mijenjaš položaj aviona. Dugme **Linearna** prikazuje broj provjera na istim koordinatama. Kartica **Performanse** koristi simulirane rasporede za poređenje upita, izgradnje i ukupnog vremena. Mjerenja na stvarnim lokacijama pokreće zasebni program u režimu `airports`.

## Literatura

[ParGeo](https://doi.org/10.4230/LIPIcs.ESA.2022.88) daje osnovu za podjelu nezavisnih upita. [Parallel kd-tree with Batch Updates](https://doi.org/10.1145/3709712) opisuje rekurzivnu podjelu podstabala. Rad [Efficient Nearest Neighbor Search Using Dynamic Programming](https://doi.org/10.1109/TPAMI.2025.3610211) motivisao je poređenje broja provjera za bliske i udaljene upite.

OpenAI Codex (GPT-6) korišten je u pripremi koda, mjerenja i dokumentacije.
