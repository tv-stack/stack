Headless Chrome 158.0.8127.109, darwin arm64, GPU: ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version). Canvas 1920x1080, median of 3 runs.

| Renderer                             | CPU | fps avg | fps 1% low | dropped | frame p95 (ms) | rAF work avg / p95 (ms) | key handler avg / max (ms) | draw calls / frame (max) | textures (MB) | JS heap (MB) | first frame (ms) |
| ------------------------------------ | --- | ------- | ---------- | ------- | -------------- | ----------------------- | -------------------------- | ------------------------ | ------------- | ------------ | ---------------- |
| @tv-stack/renderer                   | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.08 / 0.30             | 0.13 / 0.7                 | 25.8 (30)                | 56.8          | 3.3          | 59               |
| @tv-stack/renderer                   | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.34 / 1.20             | 0.54 / 4.2                 | 25.8 (30)                | 56.8          | 3.3          | 133              |
| @tv-stack/renderer                   | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.30 / 1.30             | 0.57 / 4.7                 | 25.8 (30)                | 56.8          | 3.3          | 192              |
| @tv-stack/renderer, no virtual rails | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.08 / 0.30             | 0.07 / 0.5                 | 29.1 (34)                | 40.8          | 3.4          | 52               |
| @tv-stack/renderer, no virtual rails | 4x  | 60.0    | 59.5       | 0       | 16.8           | 0.26 / 1.30             | 0.20 / 2.7                 | 29.1 (34)                | 40.8          | 3.4          | 134              |
| @tv-stack/renderer, no virtual rails | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.43 / 1.80             | 0.22 / 5.1                 | 29.1 (34)                | 40.8          | 3.4          | 232              |
| @solidtv/renderer                    | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.23 / 0.50             | 0.13 / 1.5                 | 42.4 (66)                | 58.3          | 4.2          | 78               |
| @solidtv/renderer                    | 4x  | 60.0    | 59.5       | 0       | 16.8           | 0.24 / 0.90             | 0.12 / 1.5                 | 42.5 (66)                | 58.3          | 4.2          | 195              |
| @solidtv/renderer                    | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.33 / 1.20             | 0.14 / 2.5                 | 42.3 (66)                | 58.3          | 4.2          | 286              |

| App     | JavaScript (min) | gzip     | by chunk (gzip)                                                              |
| ------- | ---------------- | -------- | ---------------------------------------------------------------------------- |
| tvstack | 111.6 KB         | 43.4 KB  | tvstack 2.5, data 3.7, tvstack-renderer 18.7, solid 15.7, tvstack-focus 2.8  |
| solidtv | 306.0 KB         | 101.4 KB | solidtv 2.0, data 3.7, solidtv-solid 16.2, solid 15.7, solidtv-renderer 63.7 |

Main thread at 4x, tvstack (busy 302 of 10302 ms, median of 230 / 251 / 294 / 302 / 309 / 326 / 508): tvstack-renderer 34.4%, (program) 34.4%, bench harness and scene data 6.7%, texSubImage2D 6.2%, (garbage collector) 2.9%, bufferSubData 1.8%, solid 1.8%, tvstack-focus 1.6%

Main thread at 4x, tvstack-all (busy 328 of 10290 ms, median of 283 / 293 / 306 / 328 / 332 / 341 / 367): (program) 35.7%, tvstack-renderer 30.8%, texSubImage2D 7.6%, bench harness and scene data 6.7%, requestAnimationFrame 2.7%, (garbage collector) 2.4%, bufferSubData 1.7%, clear 1.7%

Main thread at 4x, solidtv (busy 310 of 10297 ms, median of 248 / 253 / 286 / 310 / 312 / 338 / 340): (program) 38.9%, solidtv-renderer 25.6%, bench harness and scene data 7.7%, solidtv-solid 4.8%, requestAnimationFrame 3.8%, texImage2D 3.8%, solid 3.5%, getError 2%
