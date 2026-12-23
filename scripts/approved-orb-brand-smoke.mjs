// Pin the previously accepted pearl-blue Oyi icon set so release builds cannot
// silently return to the old wave logo. iOS uses the app icon for push banners.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const approved = {
  "ios/App/App/Assets.xcassets/AppIcon.appiconset/Frame 1.png": "831a6abd16612291583556171cb2db0f9937b8bf6a9cb4ccbf092af85d047e4d",
  "public/oyi-pearl-orb-512.png": "adf1b732bf8cdaf6cbdb2f5c68ab49f557fb8fd84a1a2509d4d7c62eb83bc287",
  "public/oyi-pearl-orb-180.png": "4931de42ef7952942b63595fa46a2436acecca85d9d565fa0d1f87eb684e861f",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-logo-transparent 3.png": "8a4c8297173d29a3fd3756460e58a19d14112a3b0a6fc5e356956e6ded0c2687",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-companion@2x.png": "97aef3d910dd87a9f6dbf7a497ebcb6221353c519094b284a56bef121d6f54e1",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-companion@3x.png": "aaad4adcc4c1455cd923dd4cb4cbdb8d2f2782d8e7cb8b649425f3d8b20f5d20",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-38@2x.png": "c219c001982bc4ab909742dbe68e2daf53e3942cd3cc315ca1f7d79751753f46",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-40@2x.png": "8949a5de4db8588368d418b16a634360fae70c8262af43fab515b9751f2550e5",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-41@2x.png": "9ed4b02c19d714f9c3f4ef525b9b248f62f1fd84621d80eabd745e002323f0ec",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-44@2x.png": "793dc8205a8ca98f3f1ccca2ebe47e353bb5c4da2871e2d41e89ffc884b75957",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-45@2x.png": "75e2ccd2d4d4f26f0a8c280f01134f7f749afc55cd5ce944d2c0281d2e9e3f85",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-49@2x.png": "b9f287379151c664eb6289dcd856046fe1fc1c4765c3a7cb341aa66a3188f933",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-notification-38@2x.png": "7ab6814f03593857e15f7eeaf95ef8d889cb536d770a2bc1ad97ba5dd5c77063",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-notification-42@2x.png": "d7a6188a202a077590e145788999ab68eb5486d18c49bb5bce4311a9f2757345",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-notification-45@2x.png": "1fbe401185b59eaf2e0ff1d3a4bd7998f0f676f8e3c0f8df35c4ce5d0b882de2",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-38@2x.png": "2b96bf7e7e3d5f98dacc34210a6654605be67d8f9646771d100561308b9b7ed0",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-42@2x.png": "48b6a851bb7194cd2568f2c8ccfacf2ee0a364b88285ceecc65afc0299767045",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-44@2x.png": "e7989d076264e222eaa5684d5d2efd2f3fdb35c4f2c04ac752ab3fbdf2fdaafe",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-45@2x.png": "cf3210e31e275d2aaea1894a0555a893f5f4c7c8483c2767bbf31e2e005702a6",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-49@2x.png": "04adef6fb5484e3e5ee0328e320041be23bb890ff6ac63534df12020c0923301"
};
for (const [path, expected] of Object.entries(approved)) {
  const data = readFileSync(path);
  assert.equal(createHash("sha256").update(data).digest("hex"), expected, `${path}: approved icon was changed`);
}
const file = readFileSync("ios/App/App/Assets.xcassets/AppIcon.appiconset/Frame 1.png");
assert.equal(file.readUInt32BE(16),1024);
assert.equal(file.readUInt32BE(20),1024);
assert.equal(file[25],2,"iOS marketing icon must be opaque RGB");
const metadata = readFileSync("src/app/layout.tsx","utf8");
assert.match(metadata,/icon: "\/oyi-pearl-orb-512\.png"/);
assert.match(metadata,/apple: "\/oyi-pearl-orb-180\.png"/);
assert.match(readFileSync("src/app/manifest.ts","utf8"),/src: "\/oyi-pearl-orb-512\.png"/);
console.log("Approved iPhone, watch notification and web orb assets verified");
