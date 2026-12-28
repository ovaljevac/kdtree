# Intel VTune Profiler

[OurAirports profili](airports/profiles.csv) · [Izvještaj](../Izvjestaj_KD_stabla.pdf) · [Mjerenja bez profilera](../Implementacija/results/airports_benchmark.csv)

Na Intel Core i3-10100F snimljeno je osam profila u Intel VTune Profileru 2024.3.0. Za 1, 2, 4 i 8 niti koristili smo Hotspots sa softverskim uzorkovanjem. Svaki profil izgradnje obuhvata 300 izgradnji, a svaki profil pretrage 1000 grupa po 9599 upita.

| Niti | Izgradnja, udio aktivnog čekanja | Upiti, udio aktivnog čekanja |
|---:|---:|---:|
| 1 | 1,1% | 0,0% |
| 2 | 18,0% | 41,3% |
| 4 | 44,6% | 70,3% |
| 8 | 41,8% | 74,4% |

Udio je odnos Spin Time i CPU Time za cijeli proces. Broj niti u profilu je ukupan broj kreiranih niti. Za svaki profil direktorij `airports` sadrži tekstualni sažetak s najčešće uzorkovanim funkcijama. Za poređenje brzine koristimo mjerenja bez aktivnog profilera.

## Ponavljanje

Iz glavnog direktorija pokreni `./Implementacija/run.ps1 airports` pa `python ./VTune/airports/profile.py` uz instaliran VTune. Skripta kreira zaseban direktorij za novu seriju profila. Stariji primjeri u `VTune/reports` i `VTune/measurements.csv` odnose se na simulirane rasporede iz aplikacije.
