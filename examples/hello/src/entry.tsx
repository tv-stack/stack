import { render } from "@solidjs/web";
import { defineMiniApp } from "@tv-stack/micro/remote";
import { Hello, type HelloProps } from "./Hello";

// The mini app's entry, exposed as ./entry. A Solid host renders `component` in its own tree
// (MiniApp from @tv-stack/micro/solid); any host can call `mount` with a DOM element.
export default defineMiniApp<HelloProps>({
  meta: { name: "hello", version: import.meta.env.VITE_HELLO_VERSION || "dev", title: "Hello" },
  component: Hello,
  mount(target, { props }) {
    return render(() => <Hello who={props.who} onReady={props.onReady} />, target as HTMLElement);
  },
});
