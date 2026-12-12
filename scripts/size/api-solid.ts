// vs: plain-api
// The Solid hooks on top of the plain fetch client (@tanstack/solid-query and solid-js external).
import { createApiClient } from "@js-stack/api";
import { createApiHooks } from "@js-stack/api/solid";
import { createRoot } from "solid-js";

const api = createApiClient({ baseUrl: "https://api.example.com/v1", timeout: 10000 });
const { useFetchData, useMutateData } = createApiHooks(api);
createRoot(() => {
  const user = useFetchData<{ name: string }>({ apiConfig: { path: "/users/42", params: { full: true } } });
  const save = useMutateData<unknown, { name: string }>({ apiConfig: { path: "/me", method: "PATCH" } });
  return [user, save];
});
