param(
    [ValidateSet('Estado','Conectar','Acceso','Instalar','Desconectar','Xcode','Compilar')]
    [string]$Modo = 'Estado',
    [string]$Xcode = "$env:USERPROFILE\Downloads\Xcode.xip",
    [string]$Ipa = "$env:USERPROFILE\Downloads\Tetsu-unsigned.ipa"
)
$ErrorActionPreference = 'Stop'
$usb = "$env:ProgramFiles\usbipd-win\usbipd.exe"
$linux = @('-d','Ubuntu-24.04','-u','tetsu','--exec')
function Get-TetsuPhoneBus {
    $phones = @(& $usb list | Select-String '^([0-9]+-[0-9]+)\s+05ac:12a8\s+')
    if ($phones.Count -ne 1) { throw 'Conecta un solo iPhone desbloqueado con un cable de datos.' }
    return $phones[0].Matches[0].Groups[1].Value
}
switch ($Modo) {
    'Xcode' {
        $file = Get-Item -LiteralPath $Xcode
        if ($file.Extension -ne '.xip' -or $file.PSIsContainer) { throw 'Selecciona el Xcode.xip oficial de Apple.' }
        $path = & wsl.exe @linux wslpath -u ($file.FullName.Replace('\','/'))
        if ($LASTEXITCODE) { throw 'Ruta no disponible en Ubuntu.' }
        & wsl.exe @linux xtool-2.0.0-beta.5 xcode install $path --slim
    }
    'Compilar' {
        Push-Location -LiteralPath $PSScriptRoot
        try {
            & wsl.exe @linux bash -c 'set -e; export PATH=$HOME/.local/share/swiftly/toolchains/6.4.4/usr/bin:$PATH; work=$(mktemp -d); cp -r ios lib pubspec.yaml pubspec.lock $work/; cd $work/ios; pwd; xtool-2.0.0-beta.5 dev build --scheme Runner -c release --ipa; find . -name "*.ipa"'
        } finally { Pop-Location }
    }
    'Conectar' {
        $bus = Get-TetsuPhoneBus
        & wsl.exe @linux /bin/true
        if ($LASTEXITCODE) { throw 'No se pudo iniciar Ubuntu.' }
        if (-not (& $usb list | Select-String "^$bus\s+.*Attached")) {
            & $usb attach --wsl --busid $bus
            if ($LASTEXITCODE) { throw 'Revisa usbipd list. Si figura Not shared, usa bind desde PowerShell como administrador.' }
            Start-Sleep -Seconds 2
        }
        & wsl.exe @linux idevicepair validate | Out-Null
        if ($LASTEXITCODE) {
            & wsl.exe @linux idevicepair pair | Out-Null
            if ($LASTEXITCODE) { throw 'Desbloquea el iPhone, pulsa Confiar y repite Conectar.' }
        }
        Write-Output 'iPhone conectado a Ubuntu.'
    }
    'Desconectar' {
        $bus = Get-TetsuPhoneBus
        & $usb detach --busid $bus
    }
    'Acceso' {
        & wsl.exe @linux xtool auth login --mode password
    }
    'Instalar' {
        $file = Get-Item -LiteralPath $Ipa
        if ($file.Extension -ne '.ipa' -or $file.PSIsContainer) { throw 'Selecciona el IPA de tu propia compilacion.' }
        $path = & wsl.exe @linux wslpath -u ($file.FullName.Replace('\','/'))
        if ($LASTEXITCODE) { throw 'Ruta no disponible en Ubuntu.' }
        & wsl.exe @linux idevicepair validate | Out-Null
        if ($LASTEXITCODE) { throw 'Desbloquea el iPhone y pulsa Confiar.' }
        & wsl.exe @linux xtool install --usb $path
    }
    'Estado' {
        & wsl.exe @linux xtool --version
        & wsl.exe @linux xtool-2.0.0-beta.5 xcode status
        & wsl.exe @linux idevicepair validate | Out-Null
        if ($LASTEXITCODE) { throw 'iPhone sin conectar o pendiente de confianza.' }
        Write-Output 'iPhone emparejado. Version de iOS:'
        & wsl.exe @linux ideviceinfo -k ProductVersion
    }
}
if ($LASTEXITCODE) { throw "No se completo la operacion $Modo." }
