# Windows directory I/O

This experiment reads ordinary directories. Every timed scan enumerates the source tree, reopens files, recognizes syntax, resolves references, builds the graph and writes the full TSV. No tar input, saved file inventory, retained file handles, parsed source cache or graph reuse is used. The Windows filesystem cache was left in its normal state. These measurements do not describe a guaranteed cold disk read.

## Method

- Windows x64 on an Intel Core i7-10870H with 16 logical CPUs, Blood 0.0.30 and Node 24. The measured builds used the same toolchain. The paired runs below ran on the Windows host outside the development sandbox.
- Compare [the original scanner](https://github.com/AliAhmadi-Software/blood-lens/commit/68067d0) with [the pipelined scanner](https://github.com/AliAhmadi-Software/blood-lens/commit/e10b6aa). Both builds still use the same Win32 file calls. A Blood queue now overlaps directory discovery with reads and parsing. Each worker owns its file results until the queue drains. Resolution waits for complete file and module indexes.
- Nine rounds per configuration. Each round alternated build order and mode order. Fresh timing includes process creation and exit. Batch timing starts when sending a scan command to a resident worker and ends with its completion line. Results include report writing. Sorting and hashing happen outside that interval.
- Every measured scan checked zero application cache hits, worker count, files touched, total bytes, skip count, row count and a SHA-256 digest of all sorted report rows. A mismatch aborts the run. Filenames, source code and individual reports are excluded from the published results.

## Paired builds

Median wall time in milliseconds. Each row links to the full measurements. `baseline` denotes the previous executable and `current` denotes the new executable.

| Input | Workers | Old fresh | New fresh | Old batch | New batch |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Installed Lib](lib24.json) | 24 | 180.824 | 174.538 | 144.433 | 139.522 |
| [Installed Lib](lib.json) | 32 | 209.373 | 203.928 | 168.026 | 158.507 |
| [Installed Lib](lib48.json) | 48 | 222.020 | 212.552 | 168.803 | 155.807 |
| [Workspace Lib](libWorkspace24.json) | 24 | 111.309 | 104.885 | 71.588 | 69.363 |
| [Workspace Lib](libWorkspace.json) | 32 | 144.044 | 131.878 | 89.736 | 82.480 |
| [Synthetic services](py.json) | 32 | 82.954 | 87.737 | 37.456 | 38.348 |
| [Memechi](memechi.json) | 32 | 67.945 | 67.343 | 8.214 | 7.704 |
| [Demo](demo.json) | 32 | 39.305 | 41.384 | 1.749 | 2.223 |

Use each row to compare versions at the same worker count. The smaller datasets show mixed results. Dispatching many small jobs can cost more than it saves. The 32-worker workspace baseline also had one 2,819 ms fresh outlier. It is included in the raw data.

The original inventory metric covered enumeration and layout. In the pipeline it also covers overlapping reads and parsing. Add the `inventory` and `local` fields **per run** to compare time to the start of global graph assembly across these builds. The [process contract](../../docs/protocol.md) describes the corresponding cumulative timestamps.

## Same build, two source directories

The installed CPython 3.13.2 library and a second ordinary folder in the development workspace on the same drive were tested. The second folder was made once with Robocopy, skipping only the already excluded `site-packages` tree and avoiding junction traversal. The 2,606 copied files were compared byte for byte. Preparing the folder took about 2.2 seconds outside the scan timings. Copying a repository per scan would defeat the purpose of this experiment.

Both inputs contained 1,741 Python files. The existing `venv` directory exclusion omits two files in the standard library's own venv package. The scanner visited exactly 1,739 Python paths, skipped the same three non-UTF-8 fixtures and decoded 34,227,690 bytes from 1,736 files. All 103,400 rows matched [the previous library reference](../lib.json), including 9,694 edges and 23 cycles. Equality here measures regressions against that reference, not the correctness of every inference.

For this control the **same new executable** alternated between the two directories. In these files `baseline` means the installed folder and `current` means the workspace folder. Times are medians in milliseconds.

| Workers | Installed fresh | Workspace fresh | Installed batch | Workspace batch | Workspace batch <100 ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| [8](paths8.json) | 186.320 | 128.412 | 141.365 | 81.595 | 8/9 |
| [16](paths16.json) | 190.896 | 103.691 | 141.492 | 64.833 | 9/9 |
| [24](paths24.json) | 182.588 | 102.259 | 139.796 | 61.058 | 9/9 |
| [32](paths32.json) | 212.631 | 143.889 | 168.443 | 77.925 | 9/9 |

At 24 workers, workspace batch scans ranged from **56.834 to 67.478 ms**. All nine were below 100 ms. Fresh workspace launches had a median of 102.259 ms, with only one of nine below 100 ms. The installed directory did not reach the target in any of the 72 control scans. The worker counts were measured in separate sessions, so slight differences between counts are not a reliable tuning rule.

This comparison does not isolate the cause of the difference. Directory location, filesystem state and background activity may affect the results. The workspace result cannot be attributed to the scanner changes alone.

## Reproduce

Build the previous commit separately and put its executable in a sibling directory called `baseline`. Build the current checkout using [the build instructions](../../README.md#build). Adjust the two example input paths to existing ordinary directories with identical source. Run from the current checkout in PowerShell.

```powershell
$lib = 'C:\Python313\Lib'
$other = 'D:\checkout\Lib'
node tools/benchmark.cjs ../measure installed $lib 9 32 py --against=../baseline/blood-lens.exe --reference=benchmarks/lib.json
node tools/benchmark.cjs ../measure workspace $other 9 32 py --against=../baseline/blood-lens.exe --reference=benchmarks/lib.json
node tools/benchmark.cjs ../measure paths $other 9 32 py "--against-root=$lib" --reference=benchmarks/lib.json
```

Use the saved reference only for the same dataset and line endings. To benchmark another project, omit `--reference` on the first run and use its JSON as the reference for subsequent changes. Even without an external reference the two reports must agree on every timed invocation.
