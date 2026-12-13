// @js-stack/player/mp4: progressive video files (MP4, WebM, ...) in a `<video>` element.
//   import { mp4 } from "@js-stack/player/mp4";
//   createPlayer(element, { source: "https://example.com/movie.mp4", providers: [mp4] });
import { urlWith, videoProvider } from "./video";

/**
 * The MP4 provider: a progressive file (`.mp4`, `.m4v`, `.webm`, `.mov`, `.ogv`) played by the
 * browser's own `<video>`. Reads http(s) URLs with those extensions; any other file the browser
 * plays works as `{ provider: "mp4", id: url }`. `params` become attributes of the video
 * (`poster`, `crossorigin`, `preload`).
 */
export const mp4 = videoProvider("mp4", "MP4", urlWith(/\.(mp4|m4v|webm|mov|ogv)$/i), (video, ctx) => {
  video.src = ctx.id;
});
