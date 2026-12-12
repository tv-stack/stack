Headless Chrome 158.0.8127.109, darwin arm64, GPU: ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version). Canvas 1920x1080, median of 3 runs.

| Renderer                             | CPU | fps avg | fps 1% low | dropped | frame p95 (ms) | rAF work avg / p95 (ms) | key handler avg / max (ms) | draw calls / frame (max) | textures (MB) | JS heap (MB) | first frame (ms) |
| ------------------------------------ | --- | ------- | ---------- | ------- | -------------- | ----------------------- | -------------------------- | ------------------------ | ------------- | ------------ | ---------------- |
| @tv-stack/renderer                   | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.28 / 0.70             | 0.48 / 2.7                 | 1.0 (1)                  | 40.4          | 3.1          | 46               |
| @tv-stack/renderer                   | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.12 / 0.70             | 0.22 / 2.6                 | 1.0 (1)                  | 40.4          | 3.1          | 120              |
| @tv-stack/renderer                   | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.18 / 1.20             | 0.31 / 3.0                 | 1.0 (1)                  | 40.4          | 3.1          | 176              |
| @tv-stack/renderer, no virtual rails | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.25 / 0.50             | 0.21 / 2.2                 | 1.0 (1)                  | 40.4          | 3.2          | 43               |
| @tv-stack/renderer, no virtual rails | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.14 / 0.90             | 0.09 / 1.6                 | 1.0 (1)                  | 40.4          | 3.2          | 128              |
| @tv-stack/renderer, no virtual rails | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.16 / 1.00             | 0.10 / 2.2                 | 1.0 (1)                  | 40.4          | 3.2          | 156              |
| @solidtv/renderer                    | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.30 / 0.70             | 0.21 / 2.0                 | 42.4 (66)                | 58.3          | 4.2          | 80               |
| @solidtv/renderer                    | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.09 / 0.40             | 0.07 / 1.4                 | 42.4 (66)                | 58.3          | 4.2          | 158              |
| @solidtv/renderer                    | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.13 / 0.70             | 0.11 / 1.7                 | 42.4 (66)                | 58.3          | 4.2          | 228              |

| App     | JavaScript (min) | gzip     | by chunk (gzip)                                                              |
| ------- | ---------------- | -------- | ---------------------------------------------------------------------------- |
| tvstack | 107.3 KB         | 41.6 KB  | tvstack 2.4, data 3.7, tvstack-renderer 16.9, solid 15.7, tvstack-focus 2.8  |
| solidtv | 305.9 KB         | 101.3 KB | solidtv 2.0, data 3.7, solidtv-solid 16.2, solid 15.7, solidtv-renderer 63.7 |

Main thread at 4x, tvstack (busy 250 of 10300 ms, median of 231 / 235 / 248 / 250 / 256 / 260 / 277): (program) 35.9%, tvstack-renderer 28.3%, texSubImage2D 9.6%, bench harness and scene data 7.2%, (garbage collector) 3.1%, requestAnimationFrame 2.6%, fillText 2.1%, solid 2%

Main thread at 4x, tvstack-all (busy 243 of 10292 ms, median of 218 / 230 / 232 / 243 / 249 / 250 / 267): (program) 42.5%, tvstack-renderer 23.7%, texSubImage2D 9.8%, bench harness and scene data 5.4%, requestAnimationFrame 4.1%, tvstack-focus 2.9%, (garbage collector) 2.1%, clear 2%

Main thread at 4x, solidtv (busy 241 of 10286 ms, median of 231 / 233 / 234 / 241 / 253 / 255 / 261): (program) 38.9%, solidtv-renderer 30.5%, bench harness and scene data 7.3%, solidtv-solid 4.8%, texImage2D 3%, bindTexture 1.9%, solid 1.9%, requestAnimationFrame 1.7%
