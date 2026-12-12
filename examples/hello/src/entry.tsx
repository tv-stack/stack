import { render } from "@solidjs/web";
import { defineMiniApp } from "@tv-stack/micro/remote";
import { Hello } from "./Hello";

// The mini app's entry, exposed as ./entry. A Solid host renders `component` in its own tree
// (MiniApp from @tv-stack/micro/solid); any host can call `mount` with a DOM element.
export default defineMiniApp<{ who?: string }>({
  meta: { name: "hello", version: "1.0.0", title: "Hello" },
  component: Hello,
  mount(target, { props }) {
    return render(() => <Hello who={props.who} />, target as HTMLElement);
  },
});
