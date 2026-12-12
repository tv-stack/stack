// Solid 2 helper, opt-in: import { MiniApp } from "@js-stack/micro/solid". Needs solid-js as a
// shared singleton (the preset in @js-stack/micro/vite shares it).
import { createComponent, createMemo, untrack, type Component } from "solid-js";
import { MicroError } from "./errors";
import type { MicroHost } from "./host";

/** Props of {@link MiniApp}. */
export interface MiniAppProps<P extends Record<string, any> = Record<string, any>> {
  /** The host that loads the mini app. */
  host: MicroHost;
  /** The registered name of the mini app. A change loads and shows the other one. */
  name: string;
  /** Props for the mini app's component. */
  props?: P;
}

/**
 * Renders a mini app's `component` inside the host's own Solid tree, so it shares the host's
 * owner, context and renderer. Loading is async: put it under `<Loading>` for a placeholder, and
 * under `<Errored>` for an error screen when the load fails and no fallback took over.
 *
 * ```tsx
 * <Errored fallback={(err) => <p>{String(err())}</p>}>
 *   <Loading fallback={<p>Loading…</p>}>
 *     <MiniApp host={host} name="news" props={{ city: "Hanoi" }} />
 *   </Loading>
 * </Errored>
 * ```
 */
export function MiniApp<P extends Record<string, any> = Record<string, any>>(
  props: MiniAppProps<P>,
): ReturnType<typeof createComponent> {
  const entry = createMemo(() => props.host.load(props.name));
  const view = createMemo(() => {
    const loaded = entry();
    const name = untrack(() => props.name);
    const Comp = loaded.component as Component<P> | undefined;
    if (!Comp) {
      throw new MicroError(
        "INVALID_ENTRY",
        `Mini app "${name}" has no component; mount it with host.mount instead.`,
        name,
      );
    }
    return untrack(() => createComponent(Comp, (props.props || {}) as P));
  });
  return view as unknown as ReturnType<typeof createComponent>;
}
