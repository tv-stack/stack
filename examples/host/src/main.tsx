import { Errored, Loading, createSignal } from "solid-js";
import { render } from "@solidjs/web";
import { createMicroHost, type MicroError } from "@tv-stack/micro";
import { MiniApp } from "@tv-stack/micro/solid";

const manifest = import.meta.env.VITE_HELLO_MANIFEST || "http://localhost:5181/mf-manifest.json";

// The host registers its mini apps at runtime: here the hello example, and one that does not
// exist, to show the fallback.
const host = createMicroHost({
  apps: [
    { name: "hello", manifest },
    { name: "missing", manifest: "http://localhost:5199/mf-manifest.json" },
  ],
  fallback: (error) => ({ component: () => <p class="error">Fallback: {error.message}</p> }),
  onError: (error) => console.warn(`[host] ${error.code}: ${error.message}`),
});

function App() {
  const [name, setName] = createSignal("hello");
  let slot!: HTMLDivElement;
  let unmount: (() => void) | undefined;
  const mountIt = async () => {
    unmount?.();
    unmount = (await host.mount("hello", slot, { who: "mount()" })).unmount;
  };
  return (
    <main>
      <h1>shell</h1>
      <p>
        Mini app: <button onClick={() => setName("hello")}>hello</button>{" "}
        <button onClick={() => setName("missing")}>missing (falls back)</button>
      </p>
      <div class="slot" id="solid-slot">
        <Errored fallback={(err) => <p class="error">{String((err() as MicroError).message)}</p>}>
          <Loading fallback={<p>Loading {name()}…</p>}>
            <MiniApp host={host} name={name()} props={{ who: "shell" }} />
          </Loading>
        </Errored>
      </div>
      <p>
        Framework-free path: <button onClick={mountIt}>host.mount("hello", element)</button>{" "}
        <button onClick={() => (unmount?.(), (unmount = undefined))}>unmount</button>
      </p>
      <div class="slot" id="mount-slot" ref={slot} />
    </main>
  );
}

render(() => <App />, document.getElementById("root")!);
