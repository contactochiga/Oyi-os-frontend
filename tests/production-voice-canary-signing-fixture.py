#!/usr/bin/env python3
import datetime as dt
import importlib.util
import pathlib
import plistlib
import re
import subprocess
import tempfile
import xml.etree.ElementTree as ET

root=pathlib.Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("verify",root/"scripts/verify-production-voice-canary.py")
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

team="ABCD123456"
now=dt.datetime.now(dt.timezone.utc)
profile={
  "TeamIdentifier":[team],"ExpirationDate":now+dt.timedelta(days=2),
  "Entitlements":{"application-identifier":team+"."+module.APP,module.TEAM_ENTITLEMENT:team,
                  "get-task-allow":False,"aps-environment":"production",module.ATTEST:"production"}
}
signed=dict(profile["Entitlements"])
module.check(module.APP,team,signed,profile,now)
module.check(module.APP,team,signed,{**profile,"Entitlements":{**profile["Entitlements"],module.ATTEST:["development","production"]}},now)

def deny(s,p):
    try: module.check(module.APP,team,s,p,now)
    except module.GateFailure: return
    raise AssertionError("signing gate unexpectedly passed")

for change in ({"aps-environment":"development"},{module.ATTEST:"development"},{"get-task-allow":True},
               {module.TEAM_ENTITLEMENT:"WRONG12345"},{"application-identifier":team+".*"}):
    deny({**signed,**change},profile)
    deny(signed,{**profile,"Entitlements":{**profile["Entitlements"],**change}})
for change in ({"ProvisionedDevices":["fixture"]},{"ProvisionsAllDevices":True},{"ExpirationDate":now-dt.timedelta(seconds=1)}):
    deny(signed,{**profile,**change})
deny({key:value for key,value in signed.items() if key!=module.ATTEST},profile)
watch={"application-identifier":team+"."+module.WATCH,module.TEAM_ENTITLEMENT:team,"get-task-allow":False}
module.check(module.WATCH,team,watch,{**profile,"Entitlements":watch},now)
try:module.check(module.WATCH,team,{**watch,module.ATTEST:"production"},{**profile,"Entitlements":watch},now)
except module.GateFailure:pass
else:raise AssertionError("companion entitled")

apple=root/"ios/App/App"
old=plistlib.loads((apple/"App.entitlements").read_bytes())
new=plistlib.loads((apple/"App.ProductionVoiceCanary.entitlements").read_bytes())
assert old=={"aps-environment":"development"}
assert new=={"aps-environment":"production",module.ATTEST:"production"}
proj=(root/"ios/App/App.xcodeproj/project.pbxproj").read_text()
app_settings=re.findall(r"CODE_SIGN_ENTITLEMENTS = ([^;]+);",proj)
assert app_settings.count("App/App.entitlements")==2 and app_settings.count("App/App.ProductionVoiceCanary.entitlements")==1
assert proj.count("defaultConfigurationName = Release;")==3
schemes=root/"ios/App/App.xcodeproj/xcshareddata/xcschemes"
assert ET.parse(schemes/"App.xcscheme").find("ArchiveAction").attrib["buildConfiguration"]=="Release"
assert ET.parse(schemes/"ProductionVoiceCanary.xcscheme").find("ArchiveAction").attrib["buildConfiguration"]=="ProductionVoiceCanary"
with tempfile.TemporaryDirectory() as d:
    destination=pathlib.Path(d)/"Export.plist"
    subprocess.run(["python3",str(root/"scripts/write-production-voice-canary-export-options.py"),"--team",team,
                    "--app-profile","App Fixture","--watch-profile","Watch Fixture",str(destination)],check=True,capture_output=True)
    options=plistlib.loads(destination.read_bytes())
    assert options["destination"]=="export" and options["method"]=="app-store-connect"
    assert options["provisioningProfiles"]=={module.APP:"App Fixture",module.WATCH:"Watch Fixture"}
    assert destination.stat().st_mode & 0o777==0o600
print("Canary signing fixtures: exact App ID/team, required production entitlements, non-development distribution, isolated default Release, local export only.")
