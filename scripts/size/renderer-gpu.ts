// vs: plain-renderer
// The best backend the device has (WebGPU, WebGL2, WebGL1) on top of the plain renderer.
import { createGpuRenderer } from "@tv-stack/renderer/gpu";

void createGpuRenderer({ target: document.body }).then((renderer) => {
  const card = renderer.createNode({ x: 64, y: 64, w: 240, h: 360, color: 0x202030ff, radius: 12 });
  card.insert(renderer.createNode({ y: 372, text: "Title", fontSize: 28 }));
  renderer.root.insert(card);
});
