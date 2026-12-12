Headless Chrome 158.0.8127.109, darwin arm64, GPU: ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version). Canvas 1920x1080, median of 3 runs.

| Renderer                             | CPU | fps avg | fps 1% low | dropped | frame p95 (ms) | rAF work avg / p95 (ms) | key handler avg / max (ms) | draw calls / frame (max) | textures (MB) | JS heap (MB) | first frame (ms) |
| ------------------------------------ | --- | ------- | ---------- | ------- | -------------- | ----------------------- | -------------------------- | ------------------------ | ------------- | ------------ | ---------------- |
| @tv-stack/renderer                   | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.30 / 0.90             | 0.39 / 2.6                 | 28.7 (33)                | 40.8          | 3.3          | 55               |
| @tv-stack/renderer                   | 4x  | 60.0    | 59.5       | 0       | 16.8           | 0.25 / 1.20             | 0.39 / 2.6                 | 28.7 (33)                | 40.8          | 3.2          | 153              |
| @tv-stack/renderer                   | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.34 / 1.70             | 0.48 / 3.1                 | 28.7 (33)                | 40.8          | 3.3          | 231              |
| @tv-stack/renderer, no virtual rails | 1x  | 60.0    | 59.5       | 0       | 16.8           | 0.30 / 0.80             | 0.18 / 2.0                 | 29.1 (34)                | 40.8          | 3.4          | 55               |
| @tv-stack/renderer, no virtual rails | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.22 / 1.10             | 0.12 / 2.1                 | 29.1 (34)                | 40.8          | 3.4          | 136              |
| @tv-stack/renderer, no virtual rails | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.32 / 1.60             | 0.18 / 3.2                 | 29.1 (34)                | 40.8          | 3.4          | 214              |
| @solidtv/renderer                    | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.16 / 0.40             | 0.09 / 1.0                 | 42.4 (66)                | 58.3          | 4.2          | 84               |
| @solidtv/renderer                    | 4x  | 60.0    | 59.5       | 0       | 16.8           | 0.18 / 0.80             | 0.12 / 2.0                 | 42.4 (66)                | 58.3          | 4.2          | 186              |
| @solidtv/renderer                    | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.17 / 1.00             | 0.13 / 2.0                 | 42.5 (66)                | 58.3          | 4.2          | 285              |

| App     | JavaScript (min) | gzip     | by chunk (gzip)                                                              |
| ------- | ---------------- | -------- | ---------------------------------------------------------------------------- |
| tvstack | 109.7 KB         | 42.7 KB  | tvstack 2.4, data 3.7, tvstack-renderer 18.0, solid 15.7, tvstack-focus 2.8  |
| solidtv | 305.9 KB         | 101.3 KB | solidtv 2.0, data 3.7, solidtv-solid 16.2, solid 15.7, solidtv-renderer 63.7 |

Main thread at 4x, tvstack (busy 322 of 10305 ms, median of 278 / 285 / 315 / 322 / 378 / 389 / 493): (program) 36.1%, tvstack-renderer 27.9%, texSubImage2D 9.8%, bench harness and scene data 7%, solid 2.1%, (garbage collector) 2%, requestAnimationFrame 1.4%, bufferSubData 1.3%

Main thread at 4x, tvstack-all (busy 401 of 10295 ms, median of 282 / 288 / 301 / 401 / 406 / 421 / 575): (program) 37.7%, tvstack-renderer 32.6%, texSubImage2D 7.6%, bench harness and scene data 6.1%, (garbage collector) 2.4%, clear 2.3%, requestAnimationFrame 1.9%, fillText 1.1%

Main thread at 4x, solidtv (busy 286 of 10284 ms, median of 249 / 258 / 266 / 286 / 338 / 368 / 517): (program) 36.9%, solidtv-renderer 29.4%, bench harness and scene data 6.8%, solidtv-solid 6%, texImage2D 5.2%, solid 2.7%, drawElements 2.1%, (garbage collector) 2%
