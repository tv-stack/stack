/** @jsxImportSource @tv-stack/renderer/solid */
// The home screen on @tv-stack/renderer, with @tv-stack/focus. ?virtual=0 makes every card (no
// virtual rails); ?preload=<n> preloads the posters of n cards on each side of a virtual rail's
// made ones (default 8, 0: none); ?stats shows the renderer's overlay; ?damage redraws only what
// changed; ?backend=webgl2, webgpu or auto draws with that backend (auto: the best the device has,
// with @tv-stack/renderer/gpu; default WebGL1).
import { mounted } from "../bench";
import { createRenderer, type BackendFactory } from "@tv-stack/renderer";
import { pickBackend } from "@tv-stack/renderer/gpu";
import { createAnimator } from "@tv-stack/renderer/animation";
import { createStatsOverlay } from "@tv-stack/renderer/stats";
import { render } from "@tv-stack/renderer/solid";
import { createFocusEngine } from "@tv-stack/focus";
import { App } from "./App";
import { COLORS, FONT, STAGE } from "../data";

const params = new URLSearchParams(location.search);
const want = params.get("backend");
// WebGPU starts asynchronously: the backend is picked before the renderer is made.
const picked: Promise<BackendFactory | undefined> =
  want === "webgpu" || want === "webgl2" || want === "auto"
    ? pickBackend(want === "auto" ? undefined : [want])
    : Promise.resolve(undefined);
picked.then(start);

function start(backend: BackendFactory | undefined): void {
  const renderer = createRenderer({
    target: document.getElementById("app")!,
    width: STAGE.width,
    height: STAGE.height,
    clearColor: COLORS.bg,
    damage: params.has("damage"),
    backend,
  });
  const animator = createAnimator(renderer);
  const focus = createFocusEngine();
  addEventListener("keydown", (e) => {
    if (focus.handleKey(e)) e.preventDefault();
  });

  const font = new FontFace(FONT, "url(./fonts/Roboto-Regular.woff)");
  font
    .load()
    .then((f) => (document as unknown as { fonts: { add(f: FontFace): void } }).fonts.add(f))
    .catch(() => {})
    .then(() => {
      render(
        () => (
          <App
            animator={animator}
            renderer={renderer}
            virtual={params.get("virtual") !== "0"}
            preload={params.has("preload") ? Number(params.get("preload")) : 8}
          />
        ),
        renderer,
        focus,
      );
      if (params.has("stats")) createStatsOverlay(renderer);
      Object.assign(globalThis, { __renderer: renderer, __focus: focus });
      mounted("@tv-stack/renderer");
    });
}
