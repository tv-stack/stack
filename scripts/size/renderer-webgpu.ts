// vs: plain-renderer
// The WebGPU backend (WebGL1 where it is missing) on top of the plain renderer.
import { createRenderer } from "@tv-stack/renderer";
import { requestWebGPU } from "@tv-stack/renderer/webgpu";

void requestWebGPU().then((backend) => {
  const renderer = createRenderer({ target: document.body, backend: backend || undefined });
  const card = renderer.createNode({ x: 64, y: 64, w: 240, h: 360, color: 0x202030ff, radius: 12 });
  card.insert(renderer.createNode({ y: 372, text: "Title", fontSize: 28 }));
  renderer.root.insert(card);
});
