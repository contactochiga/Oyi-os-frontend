import assert from "node:assert/strict";
import fs from "node:fs";
const s=fs.readFileSync("src/app/components/ContextualDeviceCard.tsx","utf8");
for(const marker of ['target.home_id !== scope.homeId','target.estate_id !== scope.estateId','row.device_id===deviceId&&row.home_id===homeId&&row.estate_id===estateId','commandLock.current','actions.has("temperature")','row.state?.temp_set','commandTransport:"ir"','Physical state not yet verified','setpoint<=16','setpoint>=30'])assert.ok(s.includes(marker),marker);
assert.ok(!s.includes("row.normalized_state?.temperature ??"));
console.log("Contextual device source contract passed");

for(const marker of ["tvRemoteButtonMap(row)","tvKeys.has(item.key)",'sendRemote("tv_remote"',"provider_key:definition.providerKey","physical state unverified"])assert.ok(s.includes(marker),marker);

for(const marker of ["getDeviceFamily(row)","isSimplePowerDevice(row)","normalized.curtain_position","normalized.humidity","p.batteryPercentage","formatTemperature(setpoint,unit)","if(!actorId||inFlight"])assert.ok(s.includes(marker),marker);
