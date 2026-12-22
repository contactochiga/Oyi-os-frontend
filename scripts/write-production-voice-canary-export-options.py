#!/usr/bin/env python3
"""Write local export options only; does not sign, export, upload or call Apple."""
import argparse
import os
import plistlib
import re

p=argparse.ArgumentParser(description=__doc__)
p.add_argument("--team",required=True)
p.add_argument("--app-profile",required=True)
p.add_argument("--watch-profile",required=True)
p.add_argument("destination")
args=p.parse_args()
if not re.fullmatch(r"[A-Z0-9]{10}",args.team):
    p.error("invalid team")
for profile in (args.app_profile,args.watch_profile):
    if not 1<=len(profile)<=160 or profile!=profile.strip() or any(ord(ch)<32 for ch in profile):
        p.error("invalid local provisioning profile name")
if args.app_profile == args.watch_profile:
    p.error("separate explicit App and Watch distribution profiles required")
options={
    "method":"app-store-connect","destination":"export","signingStyle":"manual","signingCertificate":"Apple Distribution",
    "teamID":args.team,"manageAppVersionAndBuildNumber":False,"uploadSymbols":False,
    "provisioningProfiles":{"com.ochiga.oyios":args.app_profile,"com.ochiga.oyios.watch":args.watch_profile}
}
try:
    fd=os.open(args.destination,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
except OSError:
    p.error("could not create new owner-only export options")
with os.fdopen(fd,"wb") as output:
    plistlib.dump(options,output)
print("Wrote local export options (no upload).")
