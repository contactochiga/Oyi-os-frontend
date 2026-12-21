#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
echo 'import Foundation' > "$tmp/main.swift"
sed -n '/^struct NativeOutgoingReservation/,/^\/\/\/ Works with/{ /^\/\/\/ Works with/d; p; }' "$root/ios/App/App/NativeVoiceBridge.swift" >> "$tmp/main.swift"
cat >> "$tmp/main.swift" <<'SWIFT'
var clock = Date()
let first = UUID()
let foreign = UUID()
let flow = NativeOutgoingLifecycle(now: { clock })
assert(!flow.reserve(.init(callId:first, expiresAt:clock.addingTimeInterval(31))))
assert(!flow.reserve(.init(callId:first, expiresAt:clock)))
assert(flow.reserve(.init(callId:first, expiresAt:clock.addingTimeInterval(1))))
assert(!flow.reserve(.init(callId:foreign, expiresAt:clock.addingTimeInterval(2))))
assert(!flow.begin(foreign) && !flow.mediaReady(first) && !flow.started(first))
clock = clock.addingTimeInterval(1)
assert(!flow.begin(first) && flow.finish(first))
assert(flow.reserve(.init(callId:first, expiresAt:clock.addingTimeInterval(2))))
assert(flow.begin(first) && !flow.begin(first) && !flow.mediaReady(first))
assert(!flow.finish(foreign) && flow.started(first) && !flow.started(first))
assert(flow.state == .connecting && !flow.mediaReady(foreign))
assert(flow.mediaReady(first) && !flow.mediaReady(first))
assert(flow.finish(first) && !flow.finish(first) && !flow.mediaReady(first))
assert(flow.reserve(.init(callId:foreign, expiresAt:clock.addingTimeInterval(2))))
assert(flow.begin(foreign) && flow.finish(foreign) && !flow.started(foreign))
print("Native outgoing single-seat lifecycle fixture passed")
SWIFT
swiftc "$tmp/main.swift" -o "$tmp/fixture"
"$tmp/fixture"
