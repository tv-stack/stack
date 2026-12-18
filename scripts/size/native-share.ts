// vs: plain-native
// The system share sheet with a text, an address and a file, on top of the root.
import { isNativeApp } from "@tv-stack/native";
import { share } from "@tv-stack/native/share";

if (isNativeApp())
  share({
    title: "News",
    text: "Read this",
    url: location.href,
    files: [{ data: new Blob(["hi"]), name: "a.txt" }],
  }).then((r) => void (document.title = String(r.completed)));
