import { createSignal } from "solid-js";

/** The mini app's screen: a greeting and a counter, so you can see it is live. */
export function Hello(props: { who?: string }) {
  const [count, setCount] = createSignal(0);
  return (
    <section class="hello">
      <h2>Hello, {props.who || "TV"}!</h2>
      <p>This screen comes from the hello mini app, loaded at runtime from its mf-manifest.json.</p>
      <button onClick={() => setCount((c) => c + 1)}>Pressed {count()} times</button>
    </section>
  );
}
