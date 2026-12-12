// vs: plain-api
// Auth with the shared token refresh on top of the plain fetch client.
import { createApiClient, isApiError } from "@js-stack/api";
import { createAuth } from "@js-stack/api/auth";

let token = localStorage.getItem("token");
const auth = createAuth({
  getToken: () => token,
  refreshToken: async () => {
    const res = await api<{ token: string }>({ path: "/auth/refresh", method: "POST", auth: false });
    token = res.token;
  },
  onAuthError: () => location.reload(),
});
const api = createApiClient({ baseUrl: "https://api.example.com/v1", timeout: 10000, auth });
api<{ name: string }>({ path: "/users/42", params: { full: true } }).then(
  (user) => void (document.body.textContent = user.name),
  (error) => void (document.body.textContent = isApiError(error, "http") ? `HTTP ${error.status}` : String(error)),
);
