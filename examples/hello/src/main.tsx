import { render } from "@solidjs/web";
import { Hello } from "./Hello";

// The mini app on its own (http://localhost:5181), for working on it without the host.
render(() => <Hello who="standalone" />, document.getElementById("root")!);
