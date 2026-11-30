# 在独立 PowerShell 7 进程中运行。NSIS 使用真实的当前用户注册表，先排除已有安装。
#Requires -Version 7.0
param([string]$ValidationDirectory, [switch]$VerifyUpgrade, [switch]$SideBySide)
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
if ($VerifyUpgrade -and -not $SideBySide) {
    $fixture = (Get-Item -LiteralPath (Join-Path $scratch 'upgrade-fixture/GitPlayground-0.0.1-win-x64-setup.exe')).FullName
}
$guid = '9a245bde-3af6-5371-8e05-69ba7ac01ead' # electron-builder 按固定 appId 派生的安装标识。
$processName = 'GitPlayground'
$shortcutName = $manifest.build.nsis.shortcutName
if ($SideBySide) {
    # 已安装正式版的开发机使用独立安装标识与进程名；便携版仍取正式 ZIP。
    $VerifyUpgrade = $true
    $processName = $shortcutName = 'GitPlaygroundUpgradeTest'
    $guid = 'ea7a2fc9-b957-43c7-9d72-cd6d1acfae18'
    $installedExe = Join-Path $installDir "$processName.exe"
    $env:GIT_PLAYGROUND_UPDATE_PACKAGES = Join-Path $scratch "side-by-side/$($manifest.version)"
    $fixture = Join-Path $scratch 'side-by-side/0.0.1/GitPlayground-0.0.1-win-x64-setup.exe'
    if (-not $ValidationDirectory) {
        $env:TEMP = $env:TMP = $env:TMPDIR = $batch
        $env:npm_config_cache ??= Join-Path $scratch 'npm-cache'
        $env:ELECTRON_BUILDER_CACHE ??= Join-Path $scratch 'builder-cache'
        $env:electron_config_cache ??= Join-Path $scratch 'electron-cache'
        Push-Location -LiteralPath $root
        try {
            foreach ($version in '0.0.1', $manifest.version) {
                & node node_modules/electron-builder/cli.js --win nsis --x64 --publish never `
                    "--config.extraMetadata.version=$version" "--config.directories.output=target/webui-validation/side-by-side/$version" `
                    '--config.appId=io.github.zibuyu9190.gitplayground.upgradetest' "--config.win.executableName=$processName" `
                    "--config.nsis.guid=$guid" "--config.nsis.shortcutName=$shortcutName" `
                    '--config.nsis.createDesktopShortcut=false' '--config.nsis.createStartMenuShortcut=false'
                if ($LASTEXITCODE) { throw "独立测试安装包构建失败 $version" }
            }
        } finally { Pop-Location }
    }
} else {
    $env:GIT_PLAYGROUND_UPDATE_PACKAGES = $packages
}
$registry = "HKCU:\Software\$guid"
$uninstallKey = "Software\Microsoft\Windows\CurrentVersion\Uninstall\$guid"
foreach ($hive in 'HKCU:', 'HKLM:') {
    if ((Test-Path "$hive\Software\$guid") -or (Test-Path "$hive\$uninstallKey")) {
        throw '当前电脑已安装该产品，请在无既有安装的 Windows 账户或测试机上验收。'
    }
}
$name = $shortcutName + '.lnk'
if (-not $ValidationDirectory) {
    # 新进程可解析到临时配置，Windows Shell 也可能沿用登录账户的已知文件夹。
    $env:GIT_PLAYGROUND_ORIGINAL_PROGRAMS = [Environment]::GetFolderPath('Programs')
    $env:GIT_PLAYGROUND_ORIGINAL_DESKTOP = [Environment]::GetFolderPath('DesktopDirectory')
}
$originalFolders = @($env:GIT_PLAYGROUND_ORIGINAL_PROGRAMS, $env:GIT_PLAYGROUND_ORIGINAL_DESKTOP)
foreach ($folder in $originalFolders) {
    $link = Join-Path $folder $name
    if (Test-Path -LiteralPath $link) { throw "已有同名快捷方式 $link" }
}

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
    & (Join-Path $PSHOME pwsh.exe) -NoProfile -File $PSCommandPath -ValidationDirectory $batch -VerifyUpgrade:$VerifyUpgrade -SideBySide:$SideBySide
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
$linkFolders = @(
    ,@((Get-ShellFolder 0x02), $originalFolders[0])
    ,@((Get-ShellFolder 0x10), $originalFolders[1])
)
$links = @($linkFolders | ForEach-Object { foreach ($folder in $_) { Join-Path $folder $name } } | Sort-Object -Unique)
foreach ($link in $links) { if (Test-Path -LiteralPath $link) { throw "已有同名快捷方式 $link" } }

function Test-PackagedApp([string]$exe) {
    $env:GIT_PLAYGROUND_EXE = $exe
    & node --test (Join-Path $PSScriptRoot 'packaged.test.cjs')
    if ($LASTEXITCODE) { throw "成品交互验证失败 $exe" }
    if (Get-Process ([IO.Path]::GetFileNameWithoutExtension($exe)) -ErrorAction SilentlyContinue | Where-Object Path -eq $exe) { throw "关闭后仍有应用进程 $exe" }
}

function Test-Updater([string]$exe) {
    $env:GIT_PLAYGROUND_EXE = $exe
    & node --test (Join-Path $PSScriptRoot 'update.test.cjs')
    if ($LASTEXITCODE) { throw "成品更新验证失败 $exe" }
}

function Find-InstalledShortcut([string[]]$folders) {
    # 每个入口必须恰好有一个真实快捷方式，初次安装和原地升级都要满足。
    $unique = @($folders | Sort-Object -Unique)
    $found = @($unique | ForEach-Object { Join-Path $_ $name } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })
    if ($found.Count -ne 1) {
        $actual = @($unique | ForEach-Object { Get-ChildItem -LiteralPath $_ -Filter 'Git*.lnk' -ErrorAction SilentlyContinue } | ForEach-Object FullName)
        $registered = Get-ItemPropertyValue $registry ShortcutName
        throw "快捷方式数量 $($found.Count)，预期 [$name]，登记名称 [$registered]，检查目录 [$($unique -join ', ')]，找到 [$($actual -join ', ')]"
    }
    return $found[0]
}

function Test-Shortcut([string]$link, [string]$profile) {
    # 经由 .lnk 打开正常桌面窗口，模拟用户点标题栏关闭按钮，检查全部子进程退出。
    $shellFolder = (New-Object -ComObject Shell.Application).NameSpace((Split-Path -LiteralPath $link))
    $target = $shellFolder.ParseName($name).ExtendedProperty('System.Link.TargetParsingPath')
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
Test-Updater (Join-Path $portable 'GitPlayground.exe')
try {
    $initial = if ($VerifyUpgrade) { $fixture } else { $installer }
    $setup = Start-Process -FilePath $initial -ArgumentList "/currentuser /S /D=$installDir" -PassThru -Wait -WindowStyle Hidden
    $location = Get-ItemPropertyValue $registry InstallLocation -ErrorAction SilentlyContinue
    if ($setup.ExitCode -ne 0 -or $location -ne $installDir) {
        throw "当前用户安装失败，退出码 $($setup.ExitCode)，登记目录 [$location]，预期 [$installDir]。"
    }
    if (-not $SideBySide) {
        foreach ($folders in $linkFolders) { Write-Output "已安装快捷方式 $(Find-InstalledShortcut $folders)" }
    }
    if ($VerifyUpgrade) {
        Test-Updater $installedExe
        # 只有新版本在原目录自行启动并显示窗口才算重启成功，随后从用户快捷方式再验收。
        $deadline = [DateTime]::UtcNow.AddSeconds(60)
        do {
            $restarted = Get-Process $processName -ErrorAction SilentlyContinue | Where-Object {
                $_.Path -eq $installedExe -and $_.MainWindowTitle -eq 'Git 图解实验室 · Git Playground'
            } | Select-Object -First 1
            if ($restarted) { break }
            Start-Sleep -Milliseconds 200
        } while ([DateTime]::UtcNow -lt $deadline)
        if (-not $restarted) { throw '新版未在原安装目录自动重启' }
        $actualVersion = (Get-Item -LiteralPath $installedExe).VersionInfo.ProductVersion
        $registeredVersion = Get-ItemPropertyValue "HKCU:\$uninstallKey" DisplayVersion
        if (-not $restarted.CloseMainWindow() -or -not $restarted.WaitForExit(15000)) { throw '新版窗口未正常退出' }
        # Windows 的 PE 版本资源可带第四段修订号 0，卸载注册表使用三段正式版本号。
        if ($actualVersion -notin @($manifest.version, "$($manifest.version).0") -or $registeredVersion -ne $manifest.version) {
            throw "更新后版本不符 $actualVersion / $registeredVersion"
        }
        Write-Output "安装版已从测试版本 0.0.1 升级到 $registeredVersion，并在原安装目录重启。"
    }
    # Pages 从便携包的这个归档导出。安装或升级完成后应得到逐字节相同的应用代码。
    $portableHash = (Get-FileHash -LiteralPath (Join-Path $portable 'resources/app.asar')).Hash
    $installedHash = (Get-FileHash -LiteralPath (Join-Path $installDir 'resources/app.asar')).Hash
    if ($portableHash -ne $installedHash) { throw '安装版与便携版的应用归档不一致' }
    Test-PackagedApp $installedExe
    if ($SideBySide) {
        foreach ($link in $links) { if (Test-Path -LiteralPath $link) { throw "独立升级测试生成了非预期的快捷方式 $link" } }
    } else {
        $index = 0
        foreach ($folders in $linkFolders) {
            Test-Shortcut (Find-InstalledShortcut $folders) (Join-Path $batch "shortcut-$index")
            $index++
        }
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
if ($SideBySide) {
    Write-Output '正式便携包、独立安装标识下的升级、重启、进程退出及卸载已通过。'
} else {
    Write-Output '便携包、安装版、开始菜单和桌面快捷方式启动、进程退出及卸载已通过。'
}
