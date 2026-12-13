1000 posters, 6 per line, focus moved down 40 lines and back (a key every 120 ms, scrolls of 200 ms), headless Chrome 158.0.8127.109, median of 3 runs.

| Grid              | CPU | JS heap MB (up / after the run) | Nodes in the tree | Quads drawn | Textures MB | First frame ms | Frame gap p50 / p95 / max ms | Gaps > 25 ms | Renderer work p50 / p95 / max ms |
| ----------------- | --- | ------------------------------- | ----------------- | ----------- | ----------- | -------------- | ---------------------------- | ------------ | -------------------------------- |
| every card made   | 1x  | 4.2 / 4.8                       | 3003 (1000 cards) | 1258        | 52.4        | 43             | 16.7 / 16.7 / 16.8           | 0            | 0.20 / 0.90 / 5.00               |
| ./virtual (reuse) | 1x  | 1.9 / 2.6                       | 129 (42 cards)    | 84          | 52.4        | 22             | 16.7 / 16.8 / 16.8           | 0            | 0.10 / 0.60 / 3.40               |
| every card made   | 4x  | 4.2 / 4.8                       | 3003 (1000 cards) | 1258        | 52.4        | 141            | 16.7 / 16.8 / 16.8           | 0            | 0.40 / 2.70 / 18.50              |
| ./virtual (reuse) | 4x  | 1.9 / 2.6                       | 129 (42 cards)    | 84          | 52.4        | 73             | 16.7 / 16.8 / 16.8           | 0            | 0.10 / 1.40 / 3.30               |
| every card made   | 6x  | 4.3 / 4.8                       | 3003 (1000 cards) | 1258        | 52.4        | 207            | 16.7 / 16.7 / 16.8           | 0            | 0.30 / 3.80 / 27.80              |
| ./virtual (reuse) | 6x  | 1.9 / 2.6                       | 129 (42 cards)    | 84          | 52.4        | 95             | 16.7 / 16.7 / 16.8           | 0            | 0.10 / 1.40 / 3.50               |
