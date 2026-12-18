# Reads only the Android app configuration. Never use a service account here.
$ErrorActionPreference = 'Stop'
Push-Location -LiteralPath $PSScriptRoot
$previous = @{}
try {
  $json = Get-Content -LiteralPath './android/app/google-services.json' -Raw | ConvertFrom-Json
  $android = @($json.client | Where-Object { $_.client_info.android_client_info.package_name -eq 'com.tetsuburger.delivery' })
  if ($android.Count -ne 1) { throw 'Revisa el paquete com.tetsuburger.delivery en Firebase.' }
  $defines = [ordered]@{
    FIREBASE_PROJECT_ID = $json.project_info.project_id
    FIREBASE_SENDER_ID = $json.project_info.project_number
    FIREBASE_APP_ID = $android[0].client_info.mobilesdk_app_id
    FIREBASE_ANDROID_API_KEY = $android[0].api_key[0].current_key
  }
  $options = @('build','apk','--release','--dart-define-from-file=dart-defines.local.json','--dart-define=APP_ENV=production','--dart-define=DELIVERY_GPS_ENABLED=true','--dart-define=TETSU_API_BASE_URL=https://tetsuburger.vercel.app')
  foreach ($key in $defines.Keys) {
    if ([string]::IsNullOrWhiteSpace($defines[$key])) { throw "Falta $key" }
    $previous[$key] = [Environment]::GetEnvironmentVariable($key,'Process')
    [Environment]::SetEnvironmentVariable($key,$defines[$key],'Process')
    $options += "--dart-define=$key=$($defines[$key])"
  }
  flutter @options
  if ($LASTEXITCODE -ne 0) { throw 'No se pudo compilar la APK.' }
} finally {
  foreach ($key in $previous.Keys) {
    [Environment]::SetEnvironmentVariable($key,$previous[$key],'Process')
  }
  Pop-Location
}
