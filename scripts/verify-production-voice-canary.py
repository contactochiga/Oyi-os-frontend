#!/usr/bin/env python3
"""Verify exact production canary signatures/profiles without exposing their data."""
import argparse
import datetime as dt
import pathlib
import plistlib
import re
import subprocess as sp
import sys
import tempfile

APP = "com.ochiga.oyios"
WATCH = "com.ochiga.oyios.watch"
ATTEST = "com.apple.developer.devicecheck.appattest-environment"
TEAM_ENTITLEMENT = "com.apple.developer.team-identifier"

class GateFailure(Exception):
    pass

def require(ok, label):
    if not ok:
        raise GateFailure(label)

def run(args, label):
    try:
        result = sp.run(args, check=False, stdout=sp.PIPE, stderr=sp.PIPE, timeout=30)
        require(result.returncode == 0, label)
        return result.stdout
    except (OSError, sp.TimeoutExpired):
        raise GateFailure(label) from None

def check(bundle, team, signed, profile, now):
    exact_app = team + "." + bundle
    signed_entitlements = signed
    profile_entitlements = profile.get("Entitlements", {})
    require(isinstance(profile_entitlements, dict), "profile has no entitlements")
    require(profile.get("TeamIdentifier") == [team], "provisioning team mismatch")
    require(not profile.get("ProvisionedDevices") and not profile.get("ProvisionsAllDevices"), "not an App Store Connect distribution profile")
    validity = profile.get("ExpirationDate")
    require(isinstance(validity, dt.datetime), "provisioning expiration unavailable")
    if validity.tzinfo is None:
        validity = validity.replace(tzinfo=dt.timezone.utc)
    require(validity > now, "provisioning profile expired")
    for values in (signed_entitlements, profile_entitlements):
        require(values.get("application-identifier") == exact_app, "exact App ID does not match")
        require(values.get(TEAM_ENTITLEMENT) == team, "signed team does not match")
        require(values.get("get-task-allow") is None or values.get("get-task-allow") is False, "development signing entitlement present")
    require(profile_entitlements.get("get-task-allow") is False, "profile does not explicitly disable debugging")
    if bundle == APP:
        require(signed_entitlements.get("aps-environment") == "production", "signed APNs entitlement is not production")
        require(profile_entitlements.get("aps-environment") == "production", "profile APNs entitlement is not production")
        require(signed_entitlements.get(ATTEST) == "production", "signed App Attest entitlement is not production")
        authorized = profile_entitlements.get(ATTEST)
        require(authorized == "production" or (isinstance(authorized, list) and "production" in authorized),
                "profile does not authorize production App Attest")
    else:
        require(ATTEST not in signed_entitlements, "production App Attest unexpectedly on companion")

def inspect(app, expected, team, now):
    require(app.is_dir() and not app.is_symlink(), "required signed bundle missing")
    info = plistlib.loads((app / "Info.plist").read_bytes())
    require(info.get("CFBundleIdentifier") == expected, "bundle identifier mismatch")
    if expected == APP:
        require("voip" in info.get("UIBackgroundModes", []), "VoIP background mode missing")
    run(["/usr/bin/codesign", "--verify", "--deep", "--strict", str(app)], "bundle signature verification failed")
    signed = plistlib.loads(run(["/usr/bin/codesign", "--display", "--entitlements", ":-", str(app)], "signed entitlements unavailable"))
    profile_path = app / "embedded.mobileprovision"
    require(profile_path.is_file() and not profile_path.is_symlink(), "embedded provisioning profile missing")
    profile = plistlib.loads(run(["/usr/bin/security", "cms", "-D", "-i", str(profile_path)], "embedded provisioning profile could not be decoded"))
    check(expected, team, signed, profile, now)

def nested_app(where):
    if where.suffix == ".app":
        return where
    segment = where / "Products/Applications" if where.suffix == ".xcarchive" else where / "Payload"
    apps = list(segment.glob("*.app"))
    require(len(apps) == 1, "expected exactly one application")
    return apps[0]

def inspect_pair(where, team):
    app = nested_app(where)
    now = dt.datetime.now(dt.timezone.utc)
    inspect(app, APP, team, now)
    companion = list((app / "Watch").glob("*.app"))
    require(len(companion) == 1, "expected exactly one signed companion")
    inspect(companion[0], WATCH, team, now)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--team", required=True)
    parser.add_argument("archive", type=pathlib.Path)
    args = parser.parse_args()
    try:
        require(re.fullmatch(r"[A-Z0-9]{10}", args.team) is not None, "invalid team identifier")
        where=args.archive.resolve(strict=True)
        if where.suffix == ".ipa":
            with tempfile.TemporaryDirectory(prefix="oyi-verify-local-ipa-") as directory:
                # Input only as created by the explicitly selected local export.
                run(["/usr/bin/ditto","-x","-k",str(where),directory], "local IPA could not be unpacked")
                inspect_pair(pathlib.Path(directory),args.team)
        else:
            require(where.suffix in (".app",".xcarchive"), "expected .app, .xcarchive, or locally generated .ipa")
            inspect_pair(where,args.team)
    except (GateFailure, OSError, ValueError, plistlib.InvalidFileException) as error:
        label = str(error) if isinstance(error, GateFailure) else "invalid local artifact or profile"
        print("Production Voice Canary verification failed: " + label,file=sys.stderr)
        return 1
    print("Production Voice Canary: exact signed Consumer + companion team, distribution profiles, production APNs/App Attest verified.")
    return 0

if __name__ == "__main__":
    sys.exit(main())
