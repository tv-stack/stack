// vs: plain-renderer
// The WebGL2 backend on top of the plain renderer.
import { createRenderer } from "@tv-stack/renderer";
import { webgl2 } from "@tv-stack/renderer/webgl2";

const renderer = createRenderer({ target: document.body, backend: webgl2 });
const card = renderer.createNode({ x: 64, y: 64, w: 240, h: 360, color: 0x202030ff, radius: 12 });
card.insert(renderer.createNode({ y: 372, text: "Title", fontSize: 28 }));
renderer.root.insert(card);
