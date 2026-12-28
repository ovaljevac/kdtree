param([ValidateSet('demo','test','benchmark','parallel','lv4','airports','all')][string]$Mode='demo')
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
    $compiler = if (Get-Command 'g++' -ErrorAction SilentlyContinue) { (Get-Command 'g++').Source } else { 'C:\msys64\ucrt64\bin\g++.exe' }
    if (-not (Test-Path -LiteralPath $compiler)) { throw 'Install a C++17 compiler (g++) or add it to PATH.' }
    $env:PATH = (Split-Path -Parent $compiler) + ';' + $env:PATH
    New-Item -ItemType Directory -Force -Path build,results | Out-Null
    if ($Mode -eq 'airports') {
        & $compiler -std=c++17 -O2 -g -Wall -Wextra -Wpedantic -static -pthread -o build/kd_airports.exe src/benchmark_airports.cpp
        if ($LASTEXITCODE -ne 0) { throw 'Airport benchmark compilation failed.' }
        & ./build/kd_airports.exe data/airports.csv validate | Set-Content -Encoding ascii results/airports_validation.csv
        if ($LASTEXITCODE -ne 0) { throw 'Airport validation failed.' }
        & ./build/kd_airports.exe data/airports.csv measure | Set-Content -Encoding ascii results/airports_benchmark.csv
        if ($LASTEXITCODE -ne 0) { throw 'Airport benchmark failed.' }
    }
    if ($Mode -in @('demo','benchmark','all')) {
        & $compiler -std=c++17 -O2 -Wall -Wextra -Wpedantic -static -pthread -o build/kd_demo.exe src/main.cpp
        if ($LASTEXITCODE -ne 0) { throw 'Compilation failed.' }
    }
    if ($Mode -in @('demo','all')) { & ./build/kd_demo.exe demo; if ($LASTEXITCODE -ne 0) { throw 'Demo failed.' } }
    if ($Mode -in @('test','all')) {
        & $compiler -std=c++17 -O2 -Wall -Wextra -Wpedantic -static -pthread -o build/kd_tests.exe tests/test_kd_tree.cpp
        if ($LASTEXITCODE -ne 0) { throw 'Test compilation failed.' }
        & ./build/kd_tests.exe
        if ($LASTEXITCODE -ne 0) { throw 'Tests failed.' }
    }
    if ($Mode -in @('benchmark','all')) { & ./build/kd_demo.exe benchmark results; if ($LASTEXITCODE -ne 0) { throw 'Benchmark failed.' } }
    if ($Mode -in @('parallel','lv4','all')) {
        & $compiler -std=c++17 -O2 -Wall -Wextra -Wpedantic -static -pthread -o build/kd_parallel.exe src/benchmark_parallel.cpp
        if ($LASTEXITCODE -ne 0) { throw 'Parallel benchmark compilation failed.' }
    }
    if ($Mode -in @('parallel','all')) {
        & ./build/kd_parallel.exe results/benchmark_parallel.csv
        if ($LASTEXITCODE -ne 0) { throw 'Parallel benchmark failed.' }
    }
    if ($Mode -eq 'lv4') {
        & $compiler -std=c++17 -O2 -Wall -Wextra -Wpedantic -static -pthread -o build/kd_build.exe src/benchmark_build.cpp
        if ($LASTEXITCODE -ne 0) { throw 'Build benchmark compilation failed.' }
        & ./build/kd_build.exe results/benchmark_build_lv4.csv
        if ($LASTEXITCODE -ne 0) { throw 'Build benchmark failed.' }
        & ./build/kd_parallel.exe --lv4 results/benchmark_queries_lv4.csv
        if ($LASTEXITCODE -ne 0) { throw 'LV4 query benchmark failed.' }
    }
} finally { Pop-Location }
