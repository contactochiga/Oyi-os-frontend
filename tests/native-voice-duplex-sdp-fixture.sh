#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
printf 'import Foundation\nstruct Guard {\n' > "$tmp/main.swift"
sed -n '/^    static func bidirectionalAudioMID/,/^    func applyCandidate/{ /^    func applyCandidate/d; p; }' "$root/ios/App/App/NativeRelayVoiceMedia.swift" >> "$tmp/main.swift"
cat >> "$tmp/main.swift" <<'SWIFT'
}
func sdp(_ session: String = "", _ media: String = "a=mid:0\r\na=sendrecv", _ port: String = "9") -> String {
    "v=0\r\ns=-\r\n" + session + "\r\nm=audio " + port + " UDP/TLS/RTP/SAVPF 111\r\n" + media + "\r\n"
}
precondition(Guard.bidirectionalAudioMID(sdp()) == "0")
precondition(Guard.bidirectionalAudioMID(sdp("", "a=mid:audio")) == "audio")
precondition(Guard.bidirectionalAudioMID(sdp("a=recvonly")) == "0")
precondition(Guard.bidirectionalAudioMID(sdp("a=recvonly", "a=mid:0")) == nil)
for bad in [
    sdp("", "a=mid:0\r\na=sendonly"), sdp("", "a=mid:0\r\na=recvonly"),
    sdp("", "a=mid:0\r\na=inactive"), sdp("a=sendonly\r\na=sendrecv"),
    sdp("", "a=mid:0\r\na=recvonly\r\na=sendrecv"), sdp("", "a=mid:0\r\na=mid:1"),
    sdp("", "a=mid:0 1"), sdp("", "a=sendrecv"), sdp("", "a=mid:0", "0"),
    sdp("", "a=mid:0", "99999"), sdp() + "m=video 9 UDP/TLS/RTP/SAVPF 98\r\n",
    sdp() + String(repeating: "x", count: 33_000)
] { precondition(Guard.bidirectionalAudioMID(bad) == nil) }
print("Native SDP guard: exact MID, inherited bidirectionality, disabled/malformed/multi-media denials pass.")
SWIFT
swiftc "$tmp/main.swift" -o "$tmp/fixture"
"$tmp/fixture"
