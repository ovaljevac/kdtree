# Mjerenja KD stabla u Intel VTune Profileru

Mjerenja su izvedena 28. decembra 2026. na Intel Core i3-10100F s četiri fizičke jezgre i osam logičkih procesora. Korišteni su izvršni fajlovi iz `Aplikacija/Program` i Intel VTune Profiler 2024.3.0, Hotspots, korisničko uzorkovanje (SW).

## Kako čitati grafikone

Grafikoni 01–03 prikazuju vremena C++ programa bez aktivnog profilera. Za svaku raspodjelu korišteno je 500.000 stanica (sjeme 12345) i 5 miliona uniformnih upita (sjeme 98765). Svaki broj niti ponovljen je pet puta, uz rotaciju redoslijeda. Ovo je mjerenje jednog skupa po raspodjeli.

| Izvedba | Niti za izgradnju | Niti za upite |
|---|---:|---:|
| Sekvencijalno | 1 | 1 |
| Paralelni upiti | 1 | 2, 4 ili 8 |
| Paralelna izgradnja i upiti | 2, 4 ili 8 | 2, 4 ili 8 |

Ukupno vrijeme je zbir izgradnje i obrade upita unutar jednog ponavljanja. Izgradnja uključuje validaciju, kopiranje i alokaciju. Obrada obuhvata pokretanje niti i čekanje rezultata u blokovima od 500.000 upita. Generisanje podataka i provjera rezultata su izvan mjerenih faza.

Vrijeme na grafikonu 01 je medijana pet zbirova. Za jednu nit prikazano je pet samostalnih pokretanja. Za grafikon 02 svaki paralelni rezultat uparen je sa sekvencijalnim rezultatom iz istog pokretanja. Prikazana je medijana pet omjera. Zbog toga se ubrzanje može razlikovati od omjera prikazanih medijana. Grafikon 03 prikazuje medijane faza za kombinovanu izvedbu.

Kod uniformne raspodjele prelazak sa četiri na osam niti skratio je obradu upita sa 999 na 713 ms, a izgradnju sa 87,8 na 81,4 ms. Kod grupisane raspodjele obrada je pala sa 2.404 na 1.724 ms, a izgradnja sa 94,1 na 89,4 ms. Uz osam niti paralelna izgradnja dodatno je smanjila medijanu ukupnog vremena za oko 73 ms kod uniformnih i 97 ms kod grupisanih stanica u odnosu na izvedbu s paralelnim upitima.

Program je upoređivao ID stanice, kvadrat udaljenosti i broj provjera s rezultatima sekvencijalne izvedbe. Sva pokretanja su završila uspješno. Za uniformne stanice bilo je 126.662.054 provjera udaljenosti, a za grupisane 1.031.800.146 po izvedbi.

## Intel VTune

Grafikon 04 prikazuje vremena C++ programa uz uključen VTune na uniformnim stanicama. `kd_parallel.exe` mjeri jednu seriju upita po broju niti nad već izgrađenim stablom. `kd_build.exe` mjeri tri ponavljanja za svako od tri sjemena (12345, 23456 i 34567) po broju niti. Prikazane su medijane devet mjerenja izgradnje.

U profilu upita funkcija `KdTree::search` čini 94,6% CPU vremena. U profilu izgradnje izbor medijane preko `std::nth_element` čini 47,6%, a provjera ulaza 13,0%. VTune prikazuje adrese funkcija. Nazivi su provjereni u COFF tabelama simbola priloženih izvršnih fajlova.

| Program | Adresa u VTuneu | Funkcija |
|---|---|---|
| kd_parallel.exe | 0x140035cd0 | KdTree::search |
| kd_pipeline.exe | 0x14002c750 | KdTree::search |
| kd_build.exe | 0x1400dabc0 | std::__introselect, izbor medijane u KdTree::build |
| kd_build.exe | 0x140029330 | KdTree::validateStations |

VTune prikazuje ukupno trajanje cijelog procesa. Profili `pipeline_2`, `pipeline_4` i `pipeline_8` uključuju tri izvedbe u jednom procesu. Histogram uključuje i sekvencijalnu fazu. Ukupan broj niti u VTuneu broji sve niti stvorene tokom pokretanja. Program pokreće nove zadatke za svaki blok upita.

## Fajlovi

- `measurements.csv` sadrži 100 zapisa bez profilera. `summary.csv` sadrži medijane, raspone i ubrzanja. Kolona `process_ms` je trajanje cijelog pokretanja i ponavlja se za sve njegove izvedbe.
- `reports` sadrži sažetke CPU vremena iz VTunea i CSV izlaze programa tokom profiliranja.
- `analyze.py` generiše sedam grafikona u direktoriju `graphs` u PDF i PNG formatu. Grafikoni 05 i 06 prikazuju pad ukupnog vremena i broj obrađenih upita u sekundi. Za izradu su potrebni Python, ReportLab, Segoe UI i `pdftoppm`.
- Za novo mjerenje i profiliranje koristi `measure.py` i `profile.py` u zasebnoj kopiji projekta, nakon što sačuvaš postojeće rezultate. Skripta za mjerenja kreira novi `measurements.csv`, a skripta za profiliranje upisuje rezultate u `profiles` i `reports`.
