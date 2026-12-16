#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ "$(uname -s)" != Darwin ]]; then
  echo "Se necesita macOS con Xcode." >&2
  exit 1
fi
for executable in flutter xcodebuild pod; do
  command -v "$executable" >/dev/null || { echo "Falta $executable." >&2; exit 1; }
done
: "${SUPABASE_URL:?Define SUPABASE_URL}"
: "${SUPABASE_PUBLISHABLE_KEY:?Define la clave publicable de Supabase}"
[[ "$SUPABASE_URL" == https://* && "$SUPABASE_PUBLISHABLE_KEY" == sb_publishable_* ]] || {
  echo "Usa HTTPS y una clave publicable de Supabase." >&2
  exit 1
}

export BYPASS_PERMISSION_LOCATION_ALWAYS=1
flutter pub get --enforce-lockfile
options=(
  --no-pub
  --dart-define=APP_ENV=production
  --dart-define=TETSU_API_BASE_URL=https://tetsuburger.vercel.app
  "--dart-define=SUPABASE_URL=$SUPABASE_URL"
  "--dart-define=SUPABASE_PUBLISHABLE_KEY=$SUPABASE_PUBLISHABLE_KEY"
)
case "${1:-simulator}" in
  simulator) flutter build ios --simulator --debug "${options[@]}" ;;
  check) flutter build ios --release --no-codesign "${options[@]}" ;;
  device) flutter run -d "${2:?Indica el ID del iPhone}" "${options[@]}" ;;
  ipa) flutter build ipa --release "${options[@]}" ;;
  *) echo "Usa simulator, check, device o ipa." >&2; exit 1 ;;
esac
