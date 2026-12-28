# Paralelna izgradnja i pretraga K-D stabla za pronalaženje najbliže punionice

Omer Valjevac, Hamza Hadžić i Ibrahim Tabaković · Elektrotehnički fakultet Univerziteta u Sarajevu

[Finalni izvještaj](Izvjestaj_KD_stabla.pdf) · [Prezentacije](Prezentacije/) · [Mjerenja i analiza u Intel VTuneu](VTune/README.md)

Projekat poredi linearnu pretragu i K-D stablo na uniformnim i grupisanim skupovima. Obradu upita i izgradnju stabla mjerimo s 1, 2, 4 i 8 niti.

## Pokretanje iz izvornog koda

Iz glavnog direktorija u PowerShellu pokreni `./Implementacija/run.ps1 demo`. Glavni algoritam je u [kd_tree.hpp](Implementacija/src/kd_tree.hpp).

## Windows aplikacija

Na Windowsu dvaput klikni `Aplikacija/Pokreni aplikaciju.cmd` iz glavnog foldera projekta. Aplikacija koristi Microsoft Edge WebView2 Runtime i radi bez interneta. Za prenos na drugi računar kopiraj cijeli folder `Aplikacija`. Iz direktorija `Implementacija` možeš pokrenuti `./simulacija3d/desktop/build.ps1` za ponovno prevođenje u `Aplikacija/Program`. Skripta za izgradnju po potrebi preuzima WebView2 SDK s NuGeta.

U kartici **Performanse** dostupna su tri poređenja. U aplikaciji oznaka LV3 označava paralelne upite, LV4 paralelnu izgradnju, a LV3+LV4 obje faze.

- **Paralelna obrada upita** poredi obradu nad gotovim stablom. Jedna sekunda izmjerene obrade odgovara jednoj sekundi leta.
- **Paralelna izgradnja stabla** mjeri vrijeme izgradnje indeksa. Skupovi od najmanje 5 miliona stanica mjere se jednom po konfiguraciji. Za kraća mjerenja postoji opcija 20× sporije reprodukcije. Grananje stabala je shematsko.
- **Ukupno vrijeme izgradnje i obrade upita** nudi brze scenarije s 5 miliona stanica i 30, 60 ili 100 miliona upita. Za izabrani broj niti N prikazuje izvedbe 1 + 1, 1 + N i N + N, pri čemu brojevi označavaju niti za izgradnju i upite. Ako izabereš jednu nit, prikazuje se samo osnovna izvedba. Svaka izvedba zasebno gradi stablo nad istim stanicama. Avioni polete po završetku izgradnje i slete po završetku obrade.

Odaberi vrijednost s liste ili **Prilagođeno…** i upiši broj stanica i, u režimima koji obrađuju upite, broj upita. Izbor niti prati broj logičkih procesora koje Windows prijavi aplikaciji. Za odvojena mjerenja izgradnje i obrade upita možeš pokrenuti standardno poređenje s dostupnim konfiguracijama između 1, 2 i 4 niti ili uporediti osnovnu izvedbu s odabranim brojem niti. Za izgradnju je izabrani broj gornja granica. Podstabla s manje od 16.384 stanice grade se sekvencijalno.

**Pokreni mjerenje** pokreće priloženi C++ benchmark za odabrani raspored i veličinu. Zajednički režim prikazuje koliko je upita obrađeno i provjereno. **Prekini mjerenje** zaustavlja aktivno mjerenje. Dodatni rezultati za velike uniformne skupove nalaze se u `results/benchmark_build_large.csv` i `results/benchmark_pipeline.csv`, a pri izgradnji se ugrađuju u aplikaciju. Nova mjerenja ostaju u trenutnoj sesiji aplikacije.

U kartici **3D demonstracija** unesi broj aerodroma od 1 do 32 pa klikni **Nasumičan scenarij** da generišeš aerodrome i novi položaj aviona. Položaj aviona možeš promijeniti klikom na kartu ili klizačima X i Y. Koristi `Pokreni` za automatski prikaz ili `Dalje` i `Nazad` za pojedinačne korake. Dugme `Linearna` omogućava poređenje broja provjera na istim koordinatama. Demonstracija je dostupna i iz `simulacija3d/index.html` u pregledniku.

Avion i šest aerodroma predstavljaju vozilo i stanice iz malog C++ primjera. Visina služi prikazu, dok se pretraga računa u ravni X–Y. Pravila podjele, odbacivanja i izjednačenja odgovaraju C++ algoritmu. Preglednik ima vlastitu implementaciju za prikaz koraka u `simulacija3d/algorithm.js`. U njoj se medijana bira sortiranjem raspona radi jednostavnosti. Za mjerenje vremena koristi se C++ program.

## C++ program

Pokretanje u PowerShellu iz direktorija `Implementacija`:

```powershell
./run.ps1 all
```

Glavni algoritmi su u **src/kd_tree.hpp**. Počnite od funkcije `linearNearest`, zatim pogledajte `KdTree::build` i `KdTree::search`. `src/main.cpp` sadrži mali primjer i mjerenja, a `src/datasets.hpp` generisanje ulaza.

Potreban je g++ s podrškom za C++17. Skripta koristi g++ iz PATH-a ili lokalnu MSYS2 UCRT64 instalaciju. Nije potrebna dodatna C++ biblioteka. `-O2`, `-Wall`, `-Wextra` i `-Wpedantic` uključeni su u komandu prevođenja.

## Komande

```powershell
./run.ps1 demo
./run.ps1 test
./run.ps1 benchmark
./run.ps1 parallel
./run.ps1 lv4
```

Demo: vozilo na (9, 2), najbliža stanica ID 4 na (8, 1), kvadrat udaljenosti 2. Linearna pretraga radi 6 provjera, K-D stablo 3. Koordinate su sintetičke modelne jedinice, a ne geografska širina i dužina.

## Paralelna obrada upita

`nearestBatch` u `src/batch_search.hpp` dijeli upite na uzastopne blokove. Svaka nit poziva `tree.nearest` za svoj blok nad već izgrađenim stablom i upisuje rezultate na pripadajuće pozicije. Pozivajuća nit obrađuje prvi blok, a ostali se pokreću pomoću `std::async`. Pristup obradi nezavisnih upita opisuju [Wang i saradnici (2022), ParGeo, dodatak C.1.3](https://www.cs.ucr.edu/~ygu/papers/ESA22/ParGeo.pdf#page=23).

`./run.ps1 parallel` mjeri obradu 1.000, 10.000.000 i 30.000.000 upita s 1, 2 i 4 niti na 10.000 uniformno ili grupisano raspoređenih stanica. Za 1.000 upita prikazuje se medijana sedam mjerenja. Veći scenariji mjere se jednom po broju niti, u blokovima do 500.000 upita kako bi potrošnja memorije ostala ograničena. Zbir vremena blokova uključuje pokretanje i čekanje niti. Za svaki blok sve izvedbe dobijaju iste upite, a redoslijed mjerenja se rotira. Izvan mjerenja se ID, kvadrat udaljenosti i broj provjera porede sa sekvencijalnim rezultatima. Sirova mjerenja spremaju se u `results/benchmark_parallel.csv`.

## Paralelna izgradnja stabla

`KdTree(stations, 4)` dopušta do četiri niti pri izgradnji. Nakon izbora medijane pozivajuća nit obrađuje desni raspon, a dodatni zadatak lijevi. Svako podstablo dobija dio budžeta niti. Za raspone manje od 16.384 stanice izgradnja je sekvencijalna. Čvorovi se unaprijed alociraju i upisuju na indeks medijane, pa dvije grane imaju odvojene upise. `KdTree(stations)` koristi jednu nit.

`./run.ps1 lv4` odvojeno mjeri izgradnju i obradu upita s 1, 2 i 4 niti. Koristi tri sjemena za svaku raspodjelu stanica. Izgradnja se mjeri triput po skupu. Obrada 1.000, 10 miliona i 30 miliona upita mjeri se redom pet, dva i jedan put po skupu. Obrada 30 miliona upita tako daje tri nezavisna mjerenja po raspodjeli i broju niti. CSV fajlovi `results/benchmark_build_lv4.csv` i `results/benchmark_queries_lv4.csv` čuvaju sva pojedinačna mjerenja. Komanda `python analyze_lv4.py` generiše tabele i grafikone za izvještaj iz tih CSV fajlova.

## Poređenje linearne pretrage i K-D stabla

- linearna pretraga i izgradnja stabla izborom medijane po naizmjeničnim osama
- tačna pretraga najbliže stanice, determinističko izjednačenje po manjem ID-u
- ručni primjer, rubni slučajevi i automatska poređenja s referentnom pretragom
- generator uniformnih i grupisanih stanica te uniformnih upita
- početno poređenje 1.000 i 10.000 stanica, po 1.000 upita, pet ponavljanja vremena

`results/benchmark_raw.csv` čuva svako mjerenje. `analyze_results.py` pravi sažetak i grafikone uz Python i matplotlib. Za ponovnu analizu pokrenite `python analyze_results.py` u okruženju s instaliranim matplotlibom. Podaci i algoritam su nezavisni od tog alata.

Početni eksperiment koristi jednu realizaciju podataka za svaki scenario. Pet ponavljanja vremena nisu pet nezavisnih skupova podataka. Rezultati se ne mogu generalizovati na stvarnu mrežu punionica.

## Redoslijed demonstracije

1. Pokrenuti `./run.ps1 demo` i ručno provjeriti udaljenosti.
2. Otvoriti `linearNearest` i pokazati petlju kroz sve stanice.
3. Otvoriti `build` i pokazati medijanu, pa `search` i uslov za drugu granu.
4. Pokrenuti testove, zatim pokazati CSV i graf broja provjera.

## Ulazni ugovor

ID-evi stanica su jedinstveni. Koordinate moraju biti konačne i unutar +/-1e12. Stablo validira stanice pri izgradnji, a obje pretrage validiraju upit. Linearna pretraga očekuje unaprijed validirane stanice. Prazan skup daje `std::nullopt`. Kod izjednačenja kvadrata udaljenosti bira se manji ID. Osnovna verzija nema dinamičko dodavanje/brisanje.

`indexBytes` predstavlja rezervisanu memoriju čvorova, ne ukupni RAM procesa niti vršnu memoriju izgradnje. Za kopiju ulaza i skup ID-eva pri izgradnji koristi se dodatna privremena memorija.

## Rezultati i izvori

[Repozitorij projekta](https://github.com/ovaljevac/kdtree) sadrži izvorni kod, podatke i mjerenja. Skripte `analyze_results.py` i `analyze_lv4.py` koriste Python i matplotlib. Grafikone zapisuju u `Implementacija/results/figures`.

[Finalni izvještaj](Izvjestaj_KD_stabla.pdf) opisuje kako smo primijenili ideje iz radova [ParGeo](https://doi.org/10.4230/LIPIcs.ESA.2022.88), [Parallel kd-tree with Batch Updates](https://doi.org/10.1145/3709712) i [Efficient Nearest Neighbor Search Using Dynamic Programming](https://doi.org/10.1109/TPAMI.2025.3610211).

## AI podrška

OpenAI Codex (model iz porodice GPT-6; precizna podvarijanta nije izložena u sesiji) korišten je za predlaganje strukture, pisanje i doradu koda, izvršavanje provjera, obradu izmjerenih podataka i pripremu teksta i prezentacija. Autori trebaju provjeriti sadržaj i moći objasniti algoritam, eksperimente i izvore, u skladu s pravilima predmeta.
