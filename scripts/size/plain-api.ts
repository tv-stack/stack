// The fetch client alone (@js-stack/api): the base its opt-in parts are measured against. It must
// hold no module of an opt-in subpath (auth, solid) and nothing of micro or hot-update.
import { createApiClient, isApiError } from "@js-stack/api";

const api = createApiClient({ baseUrl: "https://api.example.com/v1", timeout: 10000 });
api<{ name: string }>({ path: "/users/42", params: { full: true } }).then(
  (user) => void (document.body.textContent = user.name),
  (error) => void (document.body.textContent = isApiError(error, "http") ? `HTTP ${error.status}` : String(error)),
);
