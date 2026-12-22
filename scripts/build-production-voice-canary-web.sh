#!/usr/bin/env bash
set -euo pipefail
[[ "${OYI_PRODUCTION_VOICE_CANARY_BUILD:-}" == "1" ]] || { echo "Explicit production voice canary build opt-in required" >&2; exit 1; }
[[ "${NEXT_PUBLIC_APP_BUILD_NUMBER:-}" =~ ^[1-9][0-9]*$ ]] || { echo "Set the exact approved build number" >&2; exit 1; }
export NEXT_PUBLIC_NATIVE_API_URL=https://oyi-os.onrender.com
export NEXT_PUBLIC_OYI_PRODUCTION_VOICE_PERMIT=true
export NEXT_PUBLIC_OYI_NATIVE_VOICE_SANDBOX=false
unset NEXT_PUBLIC_OYI_NATIVE_VOICE_SANDBOX_ORIGIN
export NEXT_PUBLIC_OYI_STANDARD_THREAD_VOICE=false
export NEXT_PUBLIC_OYI_MAINTENANCE_VOICE=false
export NEXT_PUBLIC_OYI_INTERNAL_CALL_PILOT=false
export NEXT_PUBLIC_PUSH_ENVIRONMENT=production
export NEXT_PUBLIC_APP_ENV=production
export NEXT_PUBLIC_COMMIT_SHA="$(git rev-parse HEAD)"
export NEXT_PUBLIC_BUILD_TIMESTAMP="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
npm run build:native-web
node scripts/verify-production-voice-canary-web.mjs out
npx cap copy ios
node scripts/verify-production-voice-canary-web.mjs ios/App/App/public
