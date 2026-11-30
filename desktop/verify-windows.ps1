# 在独立 PowerShell 7 进程中运行。NSIS 使用真实的当前用户注册表，先排除已有安装。
#Requires -Version 7.0
param([string]$ValidationDirectory)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$manifest = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$stem = "GitPlayground-$($manifest.version)-win-x64"
$packages = Join-Path $root 'target/windows'
$installer = (Get-Item -LiteralPath (Join-Path $packages "$stem-setup.exe")).FullName
$zip = (Get-Item -LiteralPath (Join-Path $packages "$stem-portable.zip")).FullName
$scratch = Join-Path $root 'target/webui-validation'
foreach ($dir in (Split-Path $scratch), $scratch) {
    $item = New-Item -ItemType Directory -Force -Path $dir
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "验证路径含重解析点 $dir" }
}
if ($ValidationDirectory) {
    $item = Get-Item -LiteralPath $ValidationDirectory
    if ($item.Parent.FullName -ne [IO.Path]::GetFullPath($scratch) -or $item.Name -notmatch '^windows-[a-f0-9]{32}$' -or
        ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw '子进程验证位置无效。' }
    $batch = $item.FullName
} else {
    $batch = (New-Item -ItemType Directory -Path (Join-Path $scratch ('windows-' + [guid]::NewGuid().ToString('N')))).FullName
}
$installDir = Join-Path $batch '安装版'
$portable = Join-Path $batch '便携版 中文路径'
$installedExe = Join-Path $installDir 'GitPlayground.exe'
$guid = '9a245bde-3af6-5371-8e05-69ba7ac01ead' # electron-builder 按固定 appId 派生的安装标识。
$registry = "HKCU:\Software\$guid"
$uninstallKey = "Software\Microsoft\Windows\CurrentVersion\Uninstall\$guid"
foreach ($hive in 'HKCU:', 'HKLM:') {
    if ((Test-Path "$hive\Software\$guid") -or (Test-Path "$hive\$uninstallKey")) {
        throw '当前电脑已安装该产品，请在无既有安装的 Windows 账户或测试机上验收。'
    }
}
$name = $manifest.build.nsis.shortcutName + '.lnk'
$realLinks = @('DesktopDirectory', 'Programs') | ForEach-Object { Join-Path ([Environment]::GetFolderPath($_)) $name }
foreach ($link in $realLinks) { if (Test-Path -LiteralPath $link) { throw "已有同名快捷方式 $link" } }

# 将 NSIS 的安装器缓存和 Electron 配置限制在项目验证目录，桌面及开始菜单仍由 Windows Shell 解析。
$env:USERPROFILE = Join-Path $batch 'profile'
$env:APPDATA = Join-Path $env:USERPROFILE 'AppData/Roaming'
$env:LOCALAPPDATA = Join-Path $env:USERPROFILE 'AppData/Local'
$env:TEMP = $env:TMP = $env:TMPDIR = $batch
foreach ($dir in $env:LOCALAPPDATA, $env:APPDATA, (Join-Path $env:USERPROFILE Desktop), (Join-Path $env:APPDATA 'Microsoft/Windows/Start Menu/Programs')) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
}
if (-not $ValidationDirectory) {
    # Shell 会缓存首次解析的文件夹。由新进程继承验证环境，避免复用真实用户路径。
    & (Join-Path $PSHOME pwsh.exe) -NoProfile -File $PSCommandPath -ValidationDirectory $batch
    exit $LASTEXITCODE
}
# 使用与 NSIS 相同的 Shell API 核对实际路径，识别域策略或重定向文件夹。
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class PlaygroundShell {
    [DllImport("shell32.dll", CharSet=CharSet.Unicode, PreserveSig=false)]
    public static extern void SHGetFolderPath(IntPtr owner, int id, IntPtr token, int flags, StringBuilder result);
}
'@
function Get-ShellFolder([int]$id) {
    $buffer = [Text.StringBuilder]::new(1024)
    [PlaygroundShell]::SHGetFolderPath([IntPtr]::Zero, $id, [IntPtr]::Zero, 0, $buffer)
    return $buffer.ToString()
}
$cacheFolder = Get-ShellFolder 0x1c
if ($cacheFolder -ne [IO.Path]::GetFullPath($env:LOCALAPPDATA)) { throw "安装器缓存未指向独立验证目录 $cacheFolder" }
$links = @(0x02, 0x10) | ForEach-Object { Join-Path (Get-ShellFolder $_) $name }
foreach ($link in $links) { if (Test-Path -LiteralPath $link) { throw "已有同名快捷方式 $link" } }

function Test-PackagedApp([string]$exe) {
    $env:GIT_PLAYGROUND_EXE = $exe
    & node --test (Join-Path $PSScriptRoot 'packaged.test.cjs')
    if ($LASTEXITCODE) { throw "成品交互验证失败 $exe" }
    if (Get-Process GitPlayground -ErrorAction SilentlyContinue | Where-Object Path -eq $exe) { throw "关闭后仍有应用进程 $exe" }
}

function Test-Shortcut([string]$link, [string]$profile) {
    # 经由 .lnk 打开正常桌面窗口，模拟用户点标题栏关闭按钮，检查全部子进程退出。
    $target = (New-Object -ComObject WScript.Shell).CreateShortcut($link).TargetPath
    if ($target -ne $installedExe) { throw "快捷方式目标错误 $link -> $target" }
    Start-Process -FilePath $link -ArgumentList "`"--user-data-dir=$profile`""
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    $window = $null
    while (-not $window -and [DateTime]::UtcNow -lt $deadline) {
        $window = Get-Process GitPlayground -ErrorAction SilentlyContinue | Where-Object {
            $_.Path -eq $installedExe -and $_.MainWindowTitle -eq 'Git 图解实验室 · Git Playground'
        } | Select-Object -First 1
        if (-not $window) { Start-Sleep -Milliseconds 150 }
    }
    if (-not $window -or -not $window.CloseMainWindow()) { throw "未能打开并关闭实验室窗口 $link" }
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while (Get-Process GitPlayground -ErrorAction SilentlyContinue | Where-Object Path -eq $installedExe) {
        if ([DateTime]::UtcNow -gt $deadline) { throw "关闭快捷方式启动的窗口后仍有进程 $link" }
        Start-Sleep -Milliseconds 150
    }
}

Write-Output "Windows $([Environment]::OSVersion.Version)，验证位置 $batch"
[IO.Compression.ZipFile]::ExtractToDirectory($zip, $portable)
Test-PackagedApp (Join-Path $portable 'GitPlayground.exe')
try {
    $setup = Start-Process -FilePath $installer -ArgumentList "/currentuser /S /D=$installDir" -PassThru -Wait -WindowStyle Hidden
    $location = Get-ItemPropertyValue $registry InstallLocation -ErrorAction SilentlyContinue
    if ($setup.ExitCode -ne 0 -or $location -ne $installDir) {
        throw "当前用户安装失败，退出码 $($setup.ExitCode)，登记目录 [$location]，预期 [$installDir]。"
    }
    Test-PackagedApp $installedExe
    $index = 0
    foreach ($link in $links) {
        Test-Shortcut $link (Join-Path $batch "shortcut-$index")
        $index++
    }
} finally {
    # 只对本次安装登记的确切目录调用卸载器，保留已有软件及其他用户数据。
    if ((Get-ItemPropertyValue $registry InstallLocation -ErrorAction SilentlyContinue) -eq $installDir) {
        $uninstaller = @(Get-ChildItem -LiteralPath $installDir -Filter 'Uninstall*.exe' -File)
        if ($uninstaller.Count -ne 1) { throw "找不到本次安装的唯一卸载器 $installDir" }
        $result = Start-Process -FilePath $uninstaller[0].FullName -ArgumentList '/currentuser /S' -PassThru -Wait -WindowStyle Hidden
        if ($result.ExitCode -ne 0) { throw "卸载失败 $($result.ExitCode)" }
    }
}
foreach ($path in @($installDir, $registry, "HKCU:\$uninstallKey") + $links) {
    if (Test-Path -LiteralPath $path) { throw "卸载后仍然存在 $path" }
}
Write-Output '便携包、安装版、开始菜单和桌面快捷方式启动、进程退出及卸载已通过。'
