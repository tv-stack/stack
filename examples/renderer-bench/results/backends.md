Headless Chrome 158.0.8127.109, darwin arm64, GPU: ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version). Canvas 1920x1080, median of 5 runs.

| Renderer                   | CPU | fps avg | fps 1% low | dropped | frame p50 / p95 (ms) | rAF work avg / p95 (ms) | key handler avg / max (ms) | draw calls / frame (max) | textures (MB) | JS heap (MB) | first frame (ms) |
| -------------------------- | --- | ------- | ---------- | ------- | -------------------- | ----------------------- | -------------------------- | ------------------------ | ------------- | ------------ | ---------------- |
| @tv-stack/renderer         | 1x  | 60.0    | 59.5       | 0       | 16.7 / 16.7          | 0.33 / 0.80             | 0.50 / 2.3                 | 25.8 (30)                | 56.8          | 3.4          | 48               |
| @tv-stack/renderer, WebGL2 | 1x  | 60.0    | 59.5       | 0       | 16.7 / 16.7          | 0.33 / 0.80             | 0.51 / 2.8                 | 25.8 (30)                | 56.8          | 3.4          | 47               |
| @tv-stack/renderer, WebGPU | 1x  | 60.0    | 59.5       | 0       | 16.7 / 16.7          | 0.38 / 0.90             | 0.42 / 2.2                 | 25.8 (30)                | 56.8          | 3.5          | 47               |
| @tv-stack/renderer         | 4x  | 60.0    | 59.5       | 0       | 16.7 / 16.7          | 0.13 / 0.70             | 0.24 / 2.3                 | 25.8 (30)                | 56.8          | 3.4          | 113              |
| @tv-stack/renderer, WebGL2 | 4x  | 60.0    | 59.5       | 0       | 16.7 / 16.7          | 0.13 / 0.70             | 0.21 / 2.6                 | 25.8 (30)                | 56.8          | 3.4          | 110              |
| @tv-stack/renderer, WebGPU | 4x  | 60.0    | 59.5       | 0       | 16.7 / 16.7          | 0.16 / 0.80             | 0.21 / 2.1                 | 25.8 (30)                | 56.8          | 3.5          | 123              |
| @tv-stack/renderer         | 6x  | 60.0    | 59.5       | 0       | 16.7 / 16.7          | 0.17 / 0.90             | 0.34 / 3.5                 | 25.8 (30)                | 56.8          | 3.4          | 188              |
| @tv-stack/renderer, WebGL2 | 6x  | 60.0    | 59.5       | 0       | 16.7 / 16.8          | 0.16 / 0.80             | 0.28 / 2.7                 | 25.8 (30)                | 56.8          | 3.4          | 192              |
| @tv-stack/renderer, WebGPU | 6x  | 60.0    | 59.5       | 0       | 16.7 / 16.7          | 0.22 / 1.20             | 0.30 / 3.1                 | 25.8 (30)                | 56.8          | 3.5          | 181              |

| App     | JavaScript (min) | gzip     | by chunk (gzip)                                                              |
| ------- | ---------------- | -------- | ---------------------------------------------------------------------------- |
| tvstack | 129.1 KB         | 48.6 KB  | tvstack 2.6, data 4.2, tvstack-renderer 23.3, solid 15.7, tvstack-focus 2.8  |
| solidtv | 307.4 KB         | 101.9 KB | solidtv 2.0, data 4.2, solidtv-solid 16.2, solid 15.7, solidtv-renderer 63.7 |

Main thread at 4x, tvstack (busy 280 of 10303 ms, median of 232 / 271 / 280 / 286 / 286): (program) 38.3%, tvstack-renderer 27.3%, bench harness and scene data 6.7%, texSubImage2D 6.7%, requestAnimationFrame 4.4%, (garbage collector) 3.2%, solid 2.9%, fillText 2.5%

Main thread at 4x, tvstack-webgl2 (busy 293 of 10309 ms, median of 254 / 281 / 293 / 301 / 348): (program) 35.3%, tvstack-renderer 33.5%, bench harness and scene data 6.7%, texSubImage2D 6.1%, (garbage collector) 2.6%, clear 1.7%, requestAnimationFrame 1.7%, useProgram 1.5%

Main thread at 4x, tvstack-webgpu (busy 335 of 10301 ms, median of 317 / 318 / 335 / 343 / 378): (program) 37.1%, tvstack-renderer 31.5%, copyExternalImageToTexture 6.1%, bench harness and scene data 4.7%, (garbage collector) 2.5%, solid 2.5%, submit 2.3%, writeBuffer 2.3%
