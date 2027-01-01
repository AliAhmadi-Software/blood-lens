# Windows full-directory study plan

This project-run benchmark uses a randomized block design. It is a follow-up to earlier exploratory timings on this machine. Those timings informed the choice of 24 workers. They are excluded from the new estimates. The measurement plan is committed before collecting the new comparison.

## Question and decision rule

Can one complete scan of each of the two existing directory trees return within 100 ms, with identical report evidence and no application cache? The primary endpoint is elapsed batch latency for the candidate on **each** directory. The target requires both empirical 95th percentiles to be strictly below 100 ms. Evaluate fresh launches separately with the same rule. Report all sub-100 counts. This is an observed latency target on one host, not a population guarantee.

## Workload and controls

- Run on Windows x64 with 24 Blood workers. Use the installed CPython 3.13.2 Lib folder and the previously existing workspace tree in place. Do not move, copy, archive, prune or rewrite inputs. Compute a manifest digest over relative paths and raw file bytes before and after the study, independently of the scanner. Check both against one another.
- Retain the original Python-only filter and exclusions. The [reference](../lib.json) requires 1,739 paths, 34,227,690 decoded bytes, three skips and 103,400 report rows. Compare the SHA-256 of sorted UTF-8 evidence, preserving duplicates and empty fields, after **every** invocation. Abort the experiment on a mismatch. Require zero reuse and all paths touched.
- Use baseline commit `cf63956` and a candidate frozen before the timed runs. Build with the same release toolchain. Record the binary digests and environment. Run serially on normal Windows with no changes to security, power, priority or OS caching settings. The OS page cache is warm. No scanner cache, retained open files between scans or precomputed input list is allowed. The manifest is a separate audit and never supplied to the scanner.
- Each of the eight conditions combines a build, location and mode. A fresh measurement spans process launch through exit. A batch measurement spans writing a request to receiving its completion line from a resident process. Use separate process and report paths per build and input. Both include writing the complete TSV. Measure with the monotonic Node high-resolution clock. Exclude validation, worker startup for batch, setup and profiling from each timed interval.
- Run two warm-up blocks followed by 32 measured blocks. Every block contains each condition once. Use four randomized cycles of eight Latin-square rotations to balance ordinal positions. Fix the schedule seed at 71827. No outlier removal or early stopping. Save all observations, including warm-ups, with anonymous input labels.
- Report median, nearest-rank p95, range and count below threshold. Estimate paired differences within each block for build and directory comparisons. A negative candidate-minus-baseline difference favors the candidate. Use 10,000 seeded circular moving-block bootstrap replicates with groups of four consecutive measured blocks for approximate 95% percentile intervals on medians and paired median differences. Use seed 41731. These intervals describe run variability on this host. Treat tail estimates from 32 observations as descriptive.
- Collect stage diagnostics separately. Time Windows open, read and close calls without changing the set of files. Distinguish elapsed time from accumulated worker time. Do not attribute a difference to an OS component without independent evidence. Directory location is confounded with file identity and metadata.

## Method references

The design follows the [NIST overview of blocking](https://www.itl.nist.gov/div898/handbook/pri/section3/pri332.htm). Windows interval timing uses [QueryPerformanceCounter](https://learn.microsoft.com/en-us/windows/win32/api/profileapi/nf-profileapi-queryperformancecounter). No external certification is claimed.

## Follow-up plan after the first comparison

The priority scheduler made workspace batches slower and did not show a clear installed-directory improvement. It was rolled back. Keep the original results, including this unsuccessful candidate. Repeat the same schedule, digest checks, decision rule and analysis once on the final FIFO build with optional profiling disabled. Compare it with the same baseline. Report this as a separate verification, without pooling samples across studies. In both datasets the label `candidate` identifies the build being compared with the baseline. An additional one-worker diagnostic is exploratory and outside the latency analysis.
