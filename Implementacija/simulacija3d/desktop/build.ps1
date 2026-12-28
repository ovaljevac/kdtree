param([string]$OutputDirectory)

$ErrorActionPreference = 'Stop'

$simulation = Split-Path -Parent $PSScriptRoot
$project = Split-Path -Parent $simulation
$workspace = Split-Path -Parent $project
if (!$OutputDirectory) { $OutputDirectory = Join-Path $workspace 'Aplikacija/Program' }
$build = Join-Path $PSScriptRoot 'build'
$output = if ([IO.Path]::IsPathRooted($OutputDirectory)) { $OutputDirectory } else { Join-Path (Get-Location).Path $OutputDirectory }
$output = [IO.Path]::GetFullPath($output)
$packages = Join-Path $PSScriptRoot 'sdk'
New-Item -ItemType Directory -Path $build, $output, $packages -Force | Out-Null

$version = '1.0.3856.49'
$package = Join-Path $packages "microsoft.web.webview2.$version.nupkg"
$sdk = Join-Path $build "webview2-$version"
$managed = Join-Path $sdk 'lib/net462'
$loader = Join-Path $sdk 'runtimes/win-x64/native/WebView2Loader.dll'
if (!(Test-Path -LiteralPath $package)) {
    $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
    $partialPackage = "$package.partial"
    Invoke-WebRequest -Uri $url -OutFile $partialPackage
    Move-Item -LiteralPath $partialPackage -Destination $package -Force
}
if (!(Test-Path -LiteralPath $loader)) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($package)
    try {
        $files = @('lib/net462/Microsoft.Web.WebView2.Core.dll', 'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
            'runtimes/win-x64/native/WebView2Loader.dll', 'LICENSE.txt')
        foreach ($name in $files) {
            $destination = Join-Path $sdk $name
            New-Item -ItemType Directory -Path (Split-Path -Parent $destination) -Force | Out-Null
            [System.IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($name), $destination, $true)
        }
    } finally {
        $zip.Dispose()
    }
}

# Keep one source for the interface. Bundle it with its stylesheet and scripts into the executable.
$html = [IO.File]::ReadAllText((Join-Path $simulation 'index.html'))
$css = [IO.File]::ReadAllText((Join-Path $simulation 'style.css'))
$html = $html.Replace('<link rel="stylesheet" href="style.css">', "<style>`n$css`n</style>")
foreach ($name in @('algorithm.js', 'scene.js', 'simulation.js', 'performance.js')) {
    $script = [IO.File]::ReadAllText((Join-Path $simulation $name))
    $html = $html.Replace("<script src=`"$name`" defer></script>", "<script>`n$script`n</script>")
}
$resource = Join-Path $build 'Simulation.html'
[IO.File]::WriteAllText($resource, $html)
$resources = @("/resource:$resource,Simulation.html")
$benchmarks = [ordered]@{
    'benchmark_parallel.csv' = 'Queries.csv'
    'benchmark_build_lv4.csv' = 'Build.csv'
    'benchmark_build_large.csv' = 'LargeBuild.csv'
    'benchmark_pipeline.csv' = 'Pipeline.csv'
}
foreach ($file in $benchmarks.Keys) {
    $saved = Join-Path $project "results/$file"
    if (Test-Path -LiteralPath $saved) { $resources += "/resource:$saved,$($benchmarks[$file])" }
}

$cppCompiler = if (Get-Command 'g++' -ErrorAction SilentlyContinue) { (Get-Command 'g++').Source } else { 'C:\msys64\ucrt64\bin\g++.exe' }
if (!(Test-Path -LiteralPath $cppCompiler)) { throw 'Za izgradnju je potreban g++ s podrškom za C++17.' }
$previousPath = $env:PATH
try {
    $env:PATH = (Split-Path -Parent $cppCompiler) + ';' + $previousPath
    foreach ($benchmark in 'parallel', 'build', 'pipeline') {
        & $cppCompiler -std=c++17 -O2 -Wall -Wextra -Wpedantic -static -pthread `
            -o (Join-Path $output "kd_$benchmark.exe") (Join-Path $project "src/benchmark_$benchmark.cpp")
        if ($LASTEXITCODE -ne 0) { throw "Prevođenje C++ mjerenja ($benchmark) nije uspjelo." }
    }
} finally {
    $env:PATH = $previousPath
}

$core = Join-Path $managed 'Microsoft.Web.WebView2.Core.dll'
$winforms = Join-Path $managed 'Microsoft.Web.WebView2.WinForms.dll'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$exe = Join-Path $output 'NajbliziAerodrom.exe'
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 "/out:$exe" `
    /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$core" "/reference:$winforms" `
    @resources (Join-Path $PSScriptRoot 'Program.cs')
if ($LASTEXITCODE -ne 0) { throw 'Prevođenje aplikacije nije uspjelo.' }
Copy-Item -LiteralPath $core, $winforms, $loader -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $sdk 'LICENSE.txt') -Destination (Join-Path $output 'WebView2-LICENSE.txt') -Force
Write-Output $exe
