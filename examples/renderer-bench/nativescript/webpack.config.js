// The tvOS bundle of the bench's src/, unchanged: @nativescript/webpack's config, taught by
// @tv-stack/nativescript/webpack to compile it as vite.config.js does for the web.
const webpack = require("@nativescript/webpack");
const { withTvStack } = require("@tv-stack/nativescript/webpack");

module.exports = (env) => {
  webpack.init(env);
  webpack.chainWebpack((config) => {
    withTvStack(config, {
      src: "../src",
      // The posters, the hero and the font, at the paths the app asks for (./img, ./fonts).
      // `pnpm images` in the bench writes public/img first.
      publicDir: "../public",
    });
  });
  return webpack.resolveConfig();
};
