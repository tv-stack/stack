Headless Chrome 158.0.8127.109, darwin arm64, GPU: ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version). Canvas 1920x1080, median of 3 runs.

| Renderer                             | CPU | fps avg | fps 1% low | dropped | frame p95 (ms) | rAF work avg / p95 (ms) | key handler avg / max (ms) | draw calls / frame (max) | textures (MB) | JS heap (MB) | first frame (ms) |
| ------------------------------------ | --- | ------- | ---------- | ------- | -------------- | ----------------------- | -------------------------- | ------------------------ | ------------- | ------------ | ---------------- |
| @tv-stack/renderer                   | 1x  | 60.0    | 59.5       | 0       | 16.7           | 0.39 / 1.30             | 0.52 / 2.4                 | 1.0 (1)                  | 88.4          | 3.1          | 45               |
| @tv-stack/renderer                   | 4x  | 60.0    | 59.5       | 0       | 16.8           | 0.21 / 1.00             | 0.25 / 2.2                 | 1.0 (1)                  | 88.4          | 3.1          | 118              |
| @tv-stack/renderer                   | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.27 / 1.70             | 0.31 / 3.2                 | 1.0 (1)                  | 88.4          | 3.1          | 178              |
| @tv-stack/renderer, no virtual rails | 1x  | 60.0    | 59.5       | 0       | 16.8           | 0.42 / 1.50             | 0.25 / 2.4                 | 1.0 (1)                  | 88.4          | 3.2          | 43               |
| @tv-stack/renderer, no virtual rails | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.20 / 1.00             | 0.10 / 1.9                 | 1.0 (1)                  | 88.4          | 3.2          | 124              |
| @tv-stack/renderer, no virtual rails | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.27 / 1.50             | 0.13 / 2.5                 | 1.0 (1)                  | 88.4          | 3.2          | 180              |
| @solidtv/renderer                    | 1x  | 60.0    | 59.5       | 0       | 16.8           | 0.29 / 0.70             | 0.20 / 1.9                 | 42.5 (66)                | 58.3          | 4.1          | 67               |
| @solidtv/renderer                    | 4x  | 60.0    | 59.5       | 0       | 16.7           | 0.11 / 0.60             | 0.07 / 1.6                 | 42.5 (66)                | 58.3          | 4.2          | 168              |
| @solidtv/renderer                    | 6x  | 60.0    | 59.5       | 0       | 16.7           | 0.13 / 0.70             | 0.08 / 2.1                 | 42.5 (66)                | 58.3          | 4.2          | 230              |

| App     | JavaScript (min) | gzip     | by chunk (gzip)                                                              |
| ------- | ---------------- | -------- | ---------------------------------------------------------------------------- |
| tvstack | 101.4 KB         | 39.3 KB  | tvstack 2.4, data 3.3, tvstack-renderer 15.0, solid 15.7, tvstack-focus 2.8  |
| solidtv | 305.1 KB         | 100.9 KB | solidtv 2.0, data 3.3, solidtv-solid 16.2, solid 15.7, solidtv-renderer 63.7 |

Main thread at 4x, tvstack (busy 344 of 10306 ms): (program) 36%, tvstack-renderer 30.1%, texSubImage2D 6.3%, fetch 5.2%, bench harness and scene data 3.9%, (garbage collector) 3.8%, createImageBitmap 2.8%, requestAnimationFrame 1.7%

Main thread at 4x, solidtv (busy 246 of 10287 ms): (program) 41.7%, solidtv-renderer 27.9%, bench harness and scene data 6.4%, solidtv-solid 4.8%, texImage2D 4.1%, requestAnimationFrame 2.9%, getError 2%, (garbage collector) 1.8%
