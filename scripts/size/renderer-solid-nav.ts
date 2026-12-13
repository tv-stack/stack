// vs: plain-renderer
// Row (virtual), Column and Grid of the Solid binding (@tv-stack/renderer/solid/nav), with the
// binding, focus, animation and virtual lists they use, on top of the plain renderer. Compare
// with renderer-solid (the binding alone).
import { createRenderer } from "@tv-stack/renderer";
import { createAnimator } from "@tv-stack/renderer/animation";
import { createComponent, createElement, render, setProp } from "@tv-stack/renderer/solid";
import { Column, Grid, Row } from "@tv-stack/renderer/solid/nav";
import { createFocusEngine } from "@tv-stack/focus";

const renderer = createRenderer({ target: document.body });
const animator = createAnimator(renderer);
const card = () => {
  const view = createElement("view");
  setProp(view, "focusable", true);
  return view;
};
render(
  () =>
    createComponent(Column, {
      h: 1080,
      animator,
      get children() {
        return [
          createComponent(Row, { w: 1920, count: 20, itemSize: 240, animator, render: card }),
          createComponent(Grid, { w: 1920, h: 600, columns: 6, itemWidth: 240, itemHeight: 360, children: [card()] }),
        ];
      },
    }),
  renderer,
  createFocusEngine(),
);
