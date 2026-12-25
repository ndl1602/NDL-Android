$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$JDK = "D:\AGENT LUONG\Installs\jdk17"
$SDK = "D:\AGENT LUONG\Installs\android-sdk"
$BT  = "$SDK\build-tools\34.0.0"
$JAR = "$SDK\platforms\android-34\android.jar"
$ROOT = "D:\AGENT LUONG\Projects\NDL-Android"
$DIST = "$ROOT\dist"
$MEDIA_OUT = "D:\AGENT LUONG\Media\Android-APKs"

$env:JAVA_HOME = $JDK
$env:Path = "$JDK\bin;$BT;$env:Path"

New-Item -ItemType Directory -Force $DIST, $MEDIA_OUT, "$ROOT\keystore" | Out-Null

# 1. Release Keystore (RSA 2048, 30 years)
$KS = "$ROOT\keystore\ndl-release.jks"
$KS_PASS = "NDLLuong2026Release"
if (!(Test-Path $KS)) {
  & "$JDK\bin\keytool.exe" -genkeypair -v -keystore $KS -storepass $KS_PASS -keypass $KS_PASS `
    -alias ndlrelease -keyalg RSA -keysize 2048 -validity 10950 `
    -dname "CN=Nguyen Duc Luong, OU=LuongAI Store, O=NDL Software, L=HoChiMinh, ST=HCM, C=VN" | Out-Null
}

# 2. Sync shared web assets for NDLPro Cam & NDL Studio
$camWww = "$ROOT\apps\ndlprocam\www"
Copy-Item "$ROOT\shell\ndl-bridge.js" "$camWww\ndl-bridge.js" -Force
Copy-Item "D:\AGENT LUONG\Projects\zve10-lut-studio\static\luts.js" "$camWww\luts.js" -Force

$stuWww = "$ROOT\apps\ndlstudio\www"
if (Test-Path $stuWww) { Remove-Item $stuWww -Recurse -Force }
New-Item -ItemType Directory -Force $stuWww | Out-Null
Copy-Item "D:\AGENT LUONG\Projects\zve10-lut-studio\static\*" $stuWww -Recurse -Force
Copy-Item "$ROOT\shell\ndl-bridge.js" "$stuWww\ndl-bridge.js" -Force

$UTF8NoBom = New-Object System.Text.UTF8Encoding($false)
function Write-Utf8([string]$p, [string]$txt) {
  [System.IO.File]::WriteAllText($p, $txt, $UTF8NoBom)
}

# Create tier optimization helper for NDL Studio (Lite vs Pro)
$tierJs = @'
(function(){
  var t = window.NDL_TIER || 'pro';
  document.documentElement.setAttribute('data-ndl-tier', t);
  window.addEventListener('DOMContentLoaded', function(){
    var tag = document.querySelector('.pro-tag');
    if (tag) {
      tag.textContent = t === 'lite' ? 'LITE' : 'PRO';
      if (t === 'lite') tag.style.background = 'linear-gradient(135deg,#22c55e,#0ea5e9)';
    }
    if (t === 'lite') {
      var up = document.getElementById('expUpscale2x');
      if (up) { up.checked = false; up.disabled = true; up.title = 'Bản Lite tắt Upscale 4K để bảo vệ RAM máy tầm trung'; }
    }
    var backBtn = document.getElementById('btnBackHome');
    window.NDLOnBack = function(){
      var openModal = document.querySelector('.modal.visible');
      if (openModal) { openModal.classList.remove('visible'); return true; }
      if (backBtn && backBtn.style.display !== 'none') { backBtn.click(); return true; }
      return false;
    };
  });
})();
'@
Write-Utf8 "$stuWww\ndl-tier.js" $tierJs

# Inject ndl-bridge.js & ndl-tier.js into NDL Studio index.html and wire native Gallery save + Lite VRAM cap in app.js
$idxHtml = [System.IO.File]::ReadAllText("$stuWww\index.html", $UTF8NoBom)
if ($idxHtml -notmatch "ndl-bridge\.js") {
  $idxHtml = $idxHtml.Replace('<script src="./luts.js', '<script src="./ndl-bridge.js"></script><script src="./ndl-tier.js"></script><script src="./luts.js')
  Write-Utf8 "$stuWww\index.html" $idxHtml
}
$appJs = [System.IO.File]::ReadAllText("$stuWww\app.js", $UTF8NoBom)
$appJs = $appJs.Replace(
  'return window.innerWidth <= 980 ? 1440 : 2048;',
  'return window.NDL_TIER === "lite" ? 1080 : (window.innerWidth <= 980 ? 1600 : 2048);'
)
$appJs = $appJs.Replace(
  'function downloadBlob(blob, filename) {',
  'function downloadBlob(blob, filename) { if (window.NDLSaveBlob) { window.NDLSaveBlob(blob, filename); return; }'
)
Write-Utf8 "$stuWww\app.js" $appJs

function Save-ResizedPng([string]$srcPath, [string]$dstPath, [int]$size) {
  $dir = Split-Path -Parent $dstPath
  New-Item -ItemType Directory -Force $dir | Out-Null
  $src = [System.Drawing.Image]::FromFile($srcPath)
  $bmp = New-Bitmap $size $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($src, 0, 0, $size, $size)
  $bmp.Save($dstPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose(); $src.Dispose()
}

function New-Bitmap([int]$w, [int]$h) {
  return New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
}

$EDITIONS = @(
  @{
    OutName    = "NDLProCam_v2.5_Android_Lite.apk"
    Pkg        = "com.luongai.ndlprocam.lite"
    Label      = "NDLPro Cam Lite"
    MinSdk     = 24
    VerCode    = 250
    VerName    = "2.5.0-lite"
    Tier       = "lite"
    Album      = "NDLProCam"
    BgColor    = "#000000"
    Fullscreen = "true"
    AssetHost  = "appassets.luongai.local"
    StartUrl   = "https://appassets.luongai.local/index.html?tier=lite"
    WwwDir     = $camWww
    IconSrc    = "D:\AGENT LUONG\Projects\LuminaProCamera\Resources\Assets.xcassets\AppIcon.appiconset\AppIcon.png"
  },
  @{
    OutName    = "NDLProCam_v2.5_Android_Pro.apk"
    Pkg        = "com.luongai.ndlprocam.pro"
    Label      = "NDLPro Cam Pro"
    MinSdk     = 29
    VerCode    = 251
    VerName    = "2.5.0-pro"
    Tier       = "pro"
    Album      = "NDLProCam"
    BgColor    = "#000000"
    Fullscreen = "true"
    AssetHost  = "appassets.luongai.local"
    StartUrl   = "https://appassets.luongai.local/index.html?tier=pro"
    WwwDir     = $camWww
    IconSrc    = "D:\AGENT LUONG\Projects\LuminaProCamera\Resources\Assets.xcassets\AppIcon.appiconset\AppIcon.png"
  },
  @{
    OutName    = "NDLStudio_v3.0_Android_Lite.apk"
    Pkg        = "com.luongai.ndlstudio.lite"
    Label      = "NDL Studio Lite"
    MinSdk     = 24
    VerCode    = 300
    VerName    = "3.0.0-lite"
    Tier       = "lite"
    Album      = "NDLStudio"
    BgColor    = "#090a0d"
    Fullscreen = "false"
    AssetHost  = "ndlstudio.ndl16022001.workers.dev"
    StartUrl   = "https://ndlstudio.ndl16022001.workers.dev/index.html?tier=lite"
    WwwDir     = $stuWww
    IconSrc    = "D:\AGENT LUONG\Projects\zve10-lut-studio\static\icon-512.png"
  },
  @{
    OutName    = "NDLStudio_v3.0_Android_Pro.apk"
    Pkg        = "com.luongai.ndlstudio.pro"
    Label      = "NDL Studio PRO"
    MinSdk     = 29
    VerCode    = 301
    VerName    = "3.0.0-pro"
    Tier       = "pro"
    Album      = "NDLStudio"
    BgColor    = "#090a0d"
    Fullscreen = "false"
    AssetHost  = "ndlstudio.ndl16022001.workers.dev"
    StartUrl   = "https://ndlstudio.ndl16022001.workers.dev/index.html?tier=pro"
    WwwDir     = $stuWww
    IconSrc    = "D:\AGENT LUONG\Projects\zve10-lut-studio\static\icon-512.png"
  }
)

foreach ($ed in $EDITIONS) {
  Write-Host "=== Building $($ed.OutName) ($($ed.Pkg), minSdk=$($ed.MinSdk)) ==="
  $work = "$ROOT\build\$($ed.Pkg)"
  if (Test-Path $work) { Remove-Item $work -Recurse -Force }
  New-Item -ItemType Directory -Force "$work\res\values", "$work\src\com\ndl\shell", "$work\gen", "$work\classes", "$work\compiled_res" | Out-Null

  # Icons across densities
  $densities = @{ "mipmap-mdpi"=48; "mipmap-hdpi"=72; "mipmap-xhdpi"=96; "mipmap-xxhdpi"=144; "mipmap-xxxhdpi"=192 }
  foreach ($kv in $densities.GetEnumerator()) {
    Save-ResizedPng $ed.IconSrc "$work\res\$($kv.Key)\ic_launcher.png" $kv.Value
  }

  # strings.xml
  $stringsXml = @"
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">$($ed.Label)</string>
</resources>
"@
  Write-Utf8 "$work\res\values\strings.xml" $stringsXml

  # AndroidManifest.xml
  $manifestXml = @"
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    package="$($ed.Pkg)"
    android:versionCode="$($ed.VerCode)"
    android:versionName="$($ed.VerName)">

    <uses-sdk android:minSdkVersion="$($ed.MinSdk)" android:targetSdkVersion="34" />

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />

    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />
    <uses-feature android:name="android.hardware.microphone" android:required="false" />

    <application
        android:allowBackup="true"
        android:hardwareAccelerated="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:usesCleartextTraffic="false"
        android:theme="@android:style/Theme.DeviceDefault.NoActionBar">

        <activity
            android:name="com.ndl.shell.MainActivity"
            android:exported="true"
            android:launchMode="singleTask"
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|uiMode">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
"@
  Write-Utf8 "$work\AndroidManifest.xml" $manifestXml

  # AppConfig.java
  $appCfgJava = @"
package com.ndl.shell;

public final class AppConfig {
    public static final String TIER = "$($ed.Tier)";
    public static final String VERSION = "$($ed.VerName)";
    public static final String ALBUM = "$($ed.Album)";
    public static final String BG_COLOR = "$($ed.BgColor)";
    public static final boolean FULLSCREEN = $($ed.Fullscreen);
    public static final boolean CLEARTEXT = false;
    public static final boolean ALLOW_REMOTE_NAV = false;
    public static final String ASSET_HOST = "$($ed.AssetHost)";
    public static final String START_URL = "$($ed.StartUrl)";
    public static final String INDEX_FILE = "index.html";
}
"@
  Write-Utf8 "$work\src\com\ndl\shell\AppConfig.java" $appCfgJava
  Copy-Item "$ROOT\shell\src\com\ndl\shell\MainActivity.java" "$work\src\com\ndl\shell\MainActivity.java" -Force

  # aapt2 compile resources
  & "$BT\aapt2.exe" compile --dir "$work\res" -o "$work\compiled_res\res.zip"
  if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed for $($ed.OutName)" }

  # aapt2 link base APK (keeps resources.arsc uncompressed for Android 11+)
  $unalignedApk = "$work\unaligned.apk"
  & "$BT\aapt2.exe" link -o $unalignedApk -I $JAR --manifest "$work\AndroidManifest.xml" `
    --java "$work\gen" "$work\compiled_res\res.zip" --auto-add-overlay
  if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed for $($ed.OutName)" }

  # javac -> classes
  $javaFiles = Get-ChildItem "$work\src","$work\gen" -Recurse -Filter "*.java" | Select-Object -ExpandProperty FullName
  & "$JDK\bin\javac.exe" -encoding UTF-8 --release 8 -cp $JAR -d "$work\classes" $javaFiles
  if ($LASTEXITCODE -ne 0) { throw "javac failed for $($ed.OutName)" }

  # d8 -> classes.dex
  $classFiles = Get-ChildItem "$work\classes" -Recurse -Filter "*.class" | Select-Object -ExpandProperty FullName
  & "$BT\d8.bat" --min-api $($ed.MinSdk) --lib $JAR --output "$work" $classFiles
  if ($LASTEXITCODE -ne 0 -or !(Test-Path "$work\classes.dex")) { throw "d8 failed for $($ed.OutName)" }

  # Append classes.dex & assets/www/* into unaligned.apk without touching uncompressed resources.arsc
  $zip = [System.IO.Compression.ZipFile]::Open($unalignedApk, [System.IO.Compression.ZipArchiveMode]::Update)
  try {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$work\classes.dex", "classes.dex", [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    $wwwRoot = (Resolve-Path $ed.WwwDir).Path
    $wwwFiles = Get-ChildItem $wwwRoot -Recurse -File
    foreach ($f in $wwwFiles) {
      $rel = $f.FullName.Substring($wwwRoot.Length).TrimStart('\','/').Replace('\','/')
      $entryName = "assets/www/$rel"
      $lvl = if ($f.Extension -match '^\.(png|jpg|jpeg|webp|mp4|webm)$') { [System.IO.Compression.CompressionLevel]::NoCompression } else { [System.IO.Compression.CompressionLevel]::Optimal }
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $entryName, $lvl) | Out-Null
    }
  } finally {
    $zip.Dispose()
  }

  # zipalign (4-byte page-aligned)
  $alignedApk = "$work\aligned.apk"
  & "$BT\zipalign.exe" -p -f 4 $unalignedApk $alignedApk
  if ($LASTEXITCODE -ne 0) { throw "zipalign failed for $($ed.OutName)" }

  # apksigner (v1 + v2 + v3 schemes for Android 7.0 -> Android 15+)
  $finalApk = "$DIST\$($ed.OutName)"
  & "$BT\apksigner.bat" sign --ks $KS --ks-pass "pass:$KS_PASS" --key-pass "pass:$KS_PASS" `
    --ks-key-alias ndlrelease --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true `
    --out $finalApk $alignedApk
  if ($LASTEXITCODE -ne 0) { throw "apksigner sign failed for $($ed.OutName)" }

  # Verify signature & badging
  & "$BT\apksigner.bat" verify --verbose $finalApk | Select-String "Verified|v1|v2|v3"
  if ($LASTEXITCODE -ne 0) { throw "apksigner verify failed for $($ed.OutName)" }
  & "$BT\aapt2.exe" dump badging $finalApk | Select-String "package:|sdkVersion:|targetSdkVersion:|application-label:"

  Copy-Item $finalApk "$MEDIA_OUT\$($ed.OutName)" -Force
}

Write-Host "`n=== ALL 4 APKS BUILT & VERIFIED ==="
Get-ChildItem $DIST -Filter "*.apk" | Select-Object Name, @{N="SizeKB";E={[Math]::Round($_.Length/1KB,1)}}, FullName | Format-Table -AutoSize
