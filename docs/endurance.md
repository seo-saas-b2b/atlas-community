# Local endurance check

From the repository root, with dependencies installed and the project's supported Node.js version, run the following command.

```sh
node scripts/endurance.mjs --seconds=30
```

The default is 10 seconds. `--seconds` accepts an integer from 1 to 300. The loop completes its current cycle after the deadline, so the reported duration can slightly exceed the requested duration. Setup and final integrity checks are outside the timed interval.

This runs sequentially in one process against an in-memory SQLite database and an in-memory object bucket, with a fixed `https://atlas.test` request origin. It uses fictional data and creates a temporary agent grant that permits reading and writing only the title column. There is no server, external request, real credential, or persistent installation. The fixture has 102 pages and 200 database rows. Each cycle lists the grant's visible pages, reads a slice of rows and one row, checks that an unrelated page is inaccessible, and updates a row. It checks that notes and priority stay hidden and verifies read results during the run and compares the final stored rows and unrelated pages against the expected state. An incorrect response or data mismatch fails the command.

JSON output reports actual duration, cycle and update counts, and count, median, p95, and maximum latency in milliseconds for each operation. Latency includes in-process request construction, handling, JSON response parsing and status checking. It excludes the content assertions after each request. Percentiles use the nearest-rank method. No warmup is discarded. Compare runs on the same machine and Node version. These measurements do not predict deployed network, storage, browser or concurrent-user performance.
