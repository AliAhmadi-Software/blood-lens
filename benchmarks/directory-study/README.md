# Directory latency on Windows

**The two-directory 100 ms target was missed.** For the retained FIFO scheduler, batch p95 was **147.62 ms** in the installed library and **71.38 ms** in the workspace. In the paired analysis the median installed-directory penalty was 74.87 ms (approximate 95% CI 72.59–77.92 ms). Windows file opening accounted for the largest measured difference.

This is a project-run, single-host study. The [decision rule and design](protocol.md) were committed [before the timed comparison](https://github.com/AliAhmadi-Software/blood-lens/commit/9c04041). The [previous build](https://github.com/AliAhmadi-Software/blood-lens/commit/cf63956) and [experimental priority scheduler](https://github.com/AliAhmadi-Software/blood-lens/commit/0e9ce9c) scanned the two existing CPython 3.13.2 Lib directories in place. No new source copies, archives or cache entries were made.

The priority scheduler regressed workspace batches by a paired median of 6.50 ms [4.99, 8.47]. We restored FIFO and [registered one verification run](https://github.com/AliAhmadi-Software/blood-lens/commit/e529800) of the [retained build](https://github.com/AliAhmadi-Software/blood-lens/commit/4dd51ee). Its optional stage timers are off during the main benchmark. The two studies are reported separately. In the raw data `candidate` refers to priority in the initial study and the retained FIFO build in verification.

## Verification of the retained build

Times are milliseconds. Each cell uses 32 observations from a balanced randomized schedule. The batch clock starts at the request and ends at its completion line. Fresh time includes process startup and exit. Both include report output. An interval in brackets is the approximate 95% moving-block bootstrap confidence interval for the **median**. The p95 column is a descriptive nearest-rank estimate.

| Input | Mode | Build | Median [95% CI] | p95 | Range | <100 ms |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| installed | batch | baseline | 138.37 [136.21, 143.38] | 149.84 | 130.07–154.74 | 0/32 |
| installed | batch | final | 136.75 [134.40, 139.42] | 147.62 | 127.94–148.73 | 0/32 |
| installed | fresh | baseline | 173.06 [170.61, 176.91] | 188.60 | 164.41–191.07 | 0/32 |
| installed | fresh | final | 169.42 [168.56, 172.95] | 187.06 | 162.99–188.31 | 0/32 |
| workspace | batch | baseline | 60.75 [59.23, 62.28] | 66.23 | 56.74–67.62 | 32/32 |
| workspace | batch | final | 60.95 [59.73, 62.08] | 71.38 | 55.95–90.24 | 32/32 |
| workspace | fresh | baseline | 100.11 [98.60, 104.07] | 110.00 | 91.72–110.95 | 16/32 |
| workspace | fresh | final | 98.67 [97.79, 100.13] | 106.53 | 93.87–112.60 | 20/32 |

## Paired differences

Subtract within each block before taking the median. Negative values mean the first condition was faster. Intervals that cross zero are inconclusive about direction. The six contrasts are exploratory, without a multiple-comparison adjustment.

| Contrast | Median difference [95% CI], ms |
| --- | ---: |
| final/installed/batch minus final/workspace/batch | 74.86 [72.59, 77.92] |
| final/installed/batch minus baseline/installed/batch | -0.71 [-6.02, 3.63] |
| final/workspace/batch minus baseline/workspace/batch | 0.24 [-1.40, 2.84] |
| final/installed/fresh minus final/workspace/fresh | 71.75 [69.35, 74.38] |
| final/installed/fresh minus baseline/installed/fresh | -2.50 [-7.42, 0.19] |
| final/workspace/fresh minus baseline/workspace/fresh | -1.73 [-4.79, 1.53] |

All four final-versus-baseline intervals include zero. These data do not establish a reliable scanner speedup. The workspace fresh median fell below 100 ms, but its p95 did not.

## Initial comparison with the priority queue

| Input | Mode | Build | Median [95% CI] | p95 | Range | <100 ms |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| installed | batch | baseline | 136.94 [134.91, 140.55] | 145.52 | 129.51–148.24 | 0/32 |
| installed | batch | priority | 137.64 [134.59, 141.84] | 147.12 | 127.88–150.72 | 0/32 |
| installed | fresh | baseline | 169.83 [168.56, 172.35] | 179.32 | 164.38–182.64 | 0/32 |
| installed | fresh | priority | 166.70 [164.46, 169.27] | 182.56 | 157.46–186.02 | 0/32 |
| workspace | batch | baseline | 60.77 [59.37, 62.23] | 67.28 | 53.64–68.28 | 32/32 |
| workspace | batch | priority | 67.38 [66.15, 68.25] | 72.32 | 60.92–72.93 | 32/32 |
| workspace | fresh | baseline | 98.90 [97.04, 99.39] | 106.42 | 92.86–108.39 | 21/32 |
| workspace | fresh | priority | 101.11 [99.52, 102.62] | 108.35 | 93.07–108.57 | 13/32 |

| Contrast | Median difference [95% CI], ms |
| --- | ---: |
| priority/installed/batch minus priority/workspace/batch | 69.72 [66.87, 73.88] |
| priority/installed/batch minus baseline/installed/batch | -0.79 [-2.29, 2.90] |
| priority/workspace/batch minus baseline/workspace/batch | 6.50 [4.99, 8.47] |
| priority/installed/fresh minus priority/workspace/fresh | 66.69 [63.41, 68.47] |
| priority/installed/fresh minus baseline/installed/fresh | -3.36 [-5.40, 0.72] |
| priority/workspace/fresh minus baseline/workspace/fresh | 2.32 [1.55, 4.02] |

## Where the time goes

Separate one-shot profiles recorded per-file Windows calls with QueryPerformanceCounter at 24 workers. Eight passes per directory and version of the reader were alternated by location. The instrumented pre-change build at [137dd07](https://github.com/AliAhmadi-Software/blood-lens/commit/137dd07) adds profiling to the previous scheduler. These diagnostics are outside the timed comparison. Each cell is the median of eight within-scan per-file medians **in microseconds**.

| Reader | Location | CreateFileW | ReadFile | CloseHandle | Blood parsing |
| --- | --- | ---: | ---: | ---: | ---: |
| FIFO, 24 workers | installed | 1150.95 | 21.75 | 26.85 | 58.80 |
| FIFO, 24 workers | workspace | 95.45 | 19.35 | 16.95 | 62.85 |
| Priority, 24 workers | installed | 1115.00 | 24.65 | 26.45 | 54.00 |
| Priority, 24 workers | workspace | 252.95 | 20.85 | 17.10 | 59.85 |
| FIFO, one worker | installed | 97.60 | 21.20 | 11.70 | 38.25 |
| FIFO, one worker | workspace | 31.60 | 16.30 | 6.40 | 37.15 |

With FIFO, median file opening was about 12 times slower in the installation tree. ReadFile and parsing times were much closer. A separate single-worker FIFO control still showed an opening penalty of about 3.1 times, so contention between scanner workers is insufficient to explain the difference. Individual intervals overlap across workers and should never be added to estimate wall latency.

The two existing directories are on the same drive. They contain the same relative Python paths and file bytes in scope, but the files have separate identities. Path, metadata, OS activity and other host effects were not independently manipulated. These observations identify the slow operation. They cannot identify the responsible Windows component. No security settings were changed.

## Validity checks

- Windows build 10.0.26300 x64, Intel Core i7-10870H, 16 logical CPUs, 24 workers, Node v24.19.0, Blood 0.0.30, LLVM-MinGW Clang 23.
- In each study, two warm-up blocks were logged separately. All 256 timed observations were retained. Scheduling and bootstrap seeds, group lengths, and the decision rule are in the [protocol](protocol.md).
- Independent pre- and post-run manifests matched across the two roots. The manifest hashes sorted relative paths, a NUL separator, each file's lowercase SHA-256 hex and an LF. It was never passed to the scanner.
- Every request had zero application cache hits and touched 1,739 paths. The same three non-UTF-8 fixtures were skipped. 1,736 files contributed 34,227,690 decoded bytes. All 103,400 sorted report rows, including duplicates and empty fields, matched the [saved digest](../lib.json). This checks regressions against the baseline and does not establish perfect language recognition.
- The OS filesystem cache was left intact. This measures repeated full scans under warm filesystem conditions. The intervals describe local variability and cannot predict performance on another machine. Measurements from previous [exploratory trials](../windows-io/README.md) were excluded.

## Audit and reproduction

- [Initial raw trials](priority-raw.json) and [initial statistics](priority-summary.json)
- [Verification raw trials](raw.json) and [verification statistics](summary.json)
- [FIFO profile](profile-previous.json), [priority profile](profile-candidate.json) and [single-worker control](profile-serial.json)

Recompute the statistics without a scanner or any Python installation.

```powershell
node tools/study-stats.cjs benchmarks/directory-study/raw.json
node tools/study-stats.cjs benchmarks/directory-study/priority-raw.json
node --test tests/study.test.cjs
```

To rerun the full study, build the baseline and the desired linked engine revision using the [Windows build guide](../../README.md#build) and keep the previous executable separately. Use two existing directories that match the reference and a new output directory outside both roots. The version under test goes in `bin/blood-lens.exe`. Run each command separately without other benchmark processes.

```powershell
$installed = 'C:\Python313\Lib'
$workspace = 'C:\checkout\Lib'
node tools/directory-study.cjs ../baseline/blood-lens.exe $installed $workspace ../study-results
node tools/profile-io.cjs $installed $workspace ../study-profile 24
node tools/profile-io.cjs $installed $workspace ../study-serial 1
```

The study script intentionally refuses a different corpus, identical binaries, existing result directory, stale report, changed source manifest or differing report. The raw `ns` field is elapsed wall time. The `local`, `graph` and `total` fields are cumulative engine timestamps in nanoseconds per the [report contract](../../docs/protocol.md).
