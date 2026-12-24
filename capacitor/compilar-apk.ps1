# Genera el APK de la app en un solo paso.
# Uso (desde cualquier carpeta):
#   powershell -ExecutionPolicy Bypass -File capacitor\compilar-apk.ps1             -> capacitor\salida\juegos-mesa.apk
#   powershell -ExecutionPolicy Bypass -File capacitor\compilar-apk.ps1 -Instalar   -> ademas lo instala en el movil conectado por USB
# Necesita: Node 20 o superior, un JDK 21 y el Android SDK (Android Studio).
param([switch]$Instalar)
$ErrorActionPreference = "Stop"

function Assert-ExitCode($paso) {
    if ($LASTEXITCODE -ne 0) { throw "Ha fallado: $paso (codigo $LASTEXITCODE)" }
}

function Get-JavaMajorVersion($carpetaJdk) {
    $fichero = Join-Path $carpetaJdk "release"
    if (-not (Test-Path $fichero)) { return 0 }
    if ((Get-Content $fichero -Raw) -match 'JAVA_VERSION="(\d+)') { return [int]$Matches[1] }
    return 0
}

# --- Node (recien instalado puede no estar aun en el PATH de la terminal)
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    $carpetaNode = Join-Path $env:ProgramFiles "nodejs"
    if (-not (Test-Path (Join-Path $carpetaNode "node.exe"))) { throw "No se encuentra Node. Instalalo con: winget install OpenJS.NodeJS.LTS" }
    $env:Path = "$carpetaNode;$env:Path"
}

# --- JDK 21 (Capacitor 7). JAVA_HOME del sistema puede apuntar a uno antiguo: no se modifica, solo aqui.
$candidatos = @($env:JAVA_HOME)
$candidatos += Get-ChildItem (Join-Path $env:USERPROFILE ".jdks"), (Join-Path $env:ProgramFiles "Java"), (Join-Path $env:ProgramFiles "Eclipse Adoptium") -Directory -ErrorAction SilentlyContinue | ForEach-Object FullName
$rutaStudio = (Get-ItemProperty "HKLM:\SOFTWARE\Android Studio" -ErrorAction SilentlyContinue).Path
if ($rutaStudio) { $candidatos += Join-Path $rutaStudio "jbr" }
$jdk = $candidatos | Where-Object { $_ -and (Get-JavaMajorVersion $_) -eq 21 } | Select-Object -First 1
if (-not $jdk) { throw "No se encuentra un JDK 21." }
$env:JAVA_HOME = $jdk
# Java usa los certificados de Windows (si un antivirus o proxy inspecciona HTTPS, los suyos estan ahi y no en el almacen de Java).
$env:JAVA_TOOL_OPTIONS = "-Djavax.net.ssl.trustStoreType=Windows-ROOT"

# --- Android SDK
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA "Android\Sdk" }
if (-not (Test-Path $env:ANDROID_HOME)) { throw "No se encuentra el Android SDK en $env:ANDROID_HOME" }

Write-Host "JDK: $jdk"
Write-Host "SDK: $env:ANDROID_HOME"

& (Join-Path $PSScriptRoot "sincronizar.ps1")

Push-Location $PSScriptRoot
try {
    if (-not (Test-Path "node_modules\@capacitor\cli")) { npm ci --no-audit --no-fund; Assert-ExitCode "npm ci" }
    npx cap sync android; Assert-ExitCode "cap sync"
    Set-Location android
    .\gradlew.bat assembleDebug --console=plain --no-daemon; Assert-ExitCode "gradlew assembleDebug"
}
finally { Pop-Location }

$salida = Join-Path $PSScriptRoot "salida"
New-Item -ItemType Directory -Force $salida | Out-Null
$apk = Join-Path $salida "juegos-mesa.apk"
Copy-Item (Join-Path $PSScriptRoot "android\app\build\outputs\apk\debug\app-debug.apk") $apk -Force
Write-Host "APK listo: $apk"

if ($Instalar) {
    # -r actualiza sin borrar los datos. Si la app instalada se firmo en otro equipo, adb lo rechaza.
    & (Join-Path $env:ANDROID_HOME "platform-tools\adb.exe") install -r $apk
    Assert-ExitCode "adb install"
}
