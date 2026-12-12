#!/usr/bin/env node
// The hot-update CLI: build, sign and check releases. See `hot-update --help`.
import { main } from "../dist/node.js";

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
