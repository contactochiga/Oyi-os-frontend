// Pin the previously accepted pearl-blue Oyi icon set so release builds cannot
// silently return to the old wave logo. iOS uses the app icon for push banners.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const approved = {
  "ios/App/App/Assets.xcassets/AppIcon.appiconset/Frame 1.png": "831a6abd16612291583556171cb2db0f9937b8bf6a9cb4ccbf092af85d047e4d",
  "public/oyi-pearl-orb-512.png": "adf1b732bf8cdaf6cbdb2f5c68ab49f557fb8fd84a1a2509d4d7c62eb83bc287",
  "public/oyi-pearl-orb-180.png": "4931de42ef7952942b63595fa46a2436acecca85d9d565fa0d1f87eb684e861f",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-logo-transparent 3.png": "d6ee207566e0d1eb8c3b9348d24da7a7971b6282d3e913724f7a97dd4559c330",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-companion@2x.png": "276886106989b37590863343e967cff5c752efcdf107c8f3851acdd381237cd9",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-companion@3x.png": "00f842074a4836a6c2c6a5d6bc92d67157423ad31bfbd0fdad76551e82bb7bae",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-38@2x.png": "e7be1937b445df0a1d90e6c350cc86515c9b89bedf846d9a0a4f1cd11f4aba85",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-40@2x.png": "a31e07454ddea80726e435e03c19431c74632144fd3b819afa2df30c8996fe65",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-41@2x.png": "de93b9ad583155e8b44c616b928ef1faad67542fd9edebba7212ff9c7ba57e5d",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-44@2x.png": "e19428d21fa54bc02e58e2361672750b9edb4d249076d4a0bac173ac3869a50a",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-45@2x.png": "66d8cdf29b54997d1922211ad9b385c42d58bf1ae8b6d222f61e5d173be06678",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-launcher-49@2x.png": "2fd627941347095b1478f419e87a326b113c235610fb1325e45a0c9894b4c16a",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-notification-38@2x.png": "bbc98a0acbf6b618ac978cec4f304b7ed69f4b2929861ec8e8426d27618d99dc",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-notification-42@2x.png": "7ff14182fa88963061d4cddd467773bd6195defe1ba31b77d7e40a00802e2fda",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-notification-45@2x.png": "06035d72dab8160e1d31f44ed14b80e917957a30a2599aa396f087005921b091",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-38@2x.png": "93b2bc54a7db777322068c80db0c14e2b565af82159e6fe377909dd8551e9014",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-42@2x.png": "1848a6969a3eb092ba9e6593218bec72367d19d17b478685c792640f4c8f0db7",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-44@2x.png": "9af356c09b35c65d0882be06a490cda082be6664b33c9311abba1ae1acba8e39",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-45@2x.png": "fffce278d3affec41357cd80fff2122c58b88a09169507d0271f10c7e2c9493e",
  "native/watchos/OyiWatch/Assets.xcassets/AppIcon.appiconset/oyi-watch-quicklook-49@2x.png": "cd017ee1218126ccd16d634a37cfb9c9dc2a2936c687b615d19f819521114996"
};
for (const [path, expected] of Object.entries(approved)) {
  const data = readFileSync(path);
  if (path.includes("AppIcon.appiconset")) assert.equal(data[25],2,`${path}: Apple icon must be opaque RGB`);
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
