# Original parser measurements

See the [Windows I/O study](windows-io/README.md) for current directory timings. This page preserves the initial parser comparison before the pipelined reader landed.

**The 100 ms directory target is still open.** A complete pass over 34,227,690 decoded bytes took a median 207.055 ms in a resident worker during the paired comparison. The same source supplied as a pre-existing uncompressed archive took 94.985 ms in a separate test. Packaging the source is additional work.

## Paired directory runs

[Raw measurements and report digests](paired.json) · Windows x64 · Intel Core i7-10870H · 16 logical CPUs · 32 Blood workers · 9 rounds per mode. All values are median elapsed milliseconds. Lower is faster.

| Input | v5 fresh | v6 fresh | v5 batch | v6 batch |
| --- | ---: | ---: | ---: | ---: |
| CPython 3.13.2 Lib | 256.745 | 251.908 | 212.349 | 207.055 |
| 1,200 synthetic Python files | 197.039 | 198.234 | 147.479 | 144.737 |
| Memechi backend | 69.173 | 59.369 | 24.499 | 13.519 |
| Mixed-language demo | 57.185 | 60.064 | 3.320 | 3.795 |

The previous local v5 executable ran in fast mode with parser fallback. The v6 build used only Blood for parsing. Both read the same directories. Each round alternated version and mode order. Two idle batch processes remained open between requests. The v5 executable was used only for comparison and is not required by this repository.

Small differences are within the variation seen between sessions. Memechi showed the clearest gain in batch mode. The larger synthetic workload was slightly slower on fresh launch.

## Independent runs with stage timings

These nine-round runs were recorded separately from the paired study. The varying times illustrate the effect of machine load. The raw files contain every measurement, worker count, report digest, and separate inventory, local processing, graph and write timings.

| Input | Workers | Files seen | Bytes decoded | Fresh | Batch | Batch under 100 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [CPython Lib](lib.json) | 32 | 1,739 | 34,227,690 | 360.042 | 273.703 | 0/9 |
| [CPython Lib](lib64.json) | 64 | 1,739 | 34,227,690 | 341.542 | 270.311 | 0/9 |
| [CPython Lib, ustar](archive.json) | 16 | 1,739 | 34,227,690 | 171.169 | 94.985 | 7/9 |
| [Synthetic services](py.json) | 32 | 1,200 | 240,259 | 210.378 | 158.610 | 0/9 |
| [Memechi](memechi.json) | 32 | 118 | 994,049 | 77.483 | 17.975 | 9/9 |
| [Demo](demo.json) | 32 | 11 | 1,041 | 59.041 | 3.180 | 9/9 |

Fresh time covers process launch through exit. Batch time runs from sending a scan request to receiving its completion line. Both include writing the full TSV. Each scan starts without application results, source bytes or a graph. The operating system file cache was left intact. No inference about cold storage latency should be drawn from these numbers.

For the 32-worker directory run, the batch medians were 41.7 ms for inventory, 212.0 ms for file reads plus local processing, 15.8 ms for the global graph and 9.0 ms for output. Stage medians need not sum to the overall median. A separate Win32 diagnostic with known paths took roughly 105–144 ms to open, read and close 1,736 files at 16–48 threads, before parsing. This is a measurement from this host, not a universal lower bound.

The uncompressed archive was 35,592,192 bytes. Creating it from an existing list of paths took about 2.96 seconds in one measurement. Archive timings exclude packaging and include rereading the tar and recomputing the report on every request. The median was below 100 ms only with a resident process. Individual requests reached 104.040 ms. Directory and archive scans produced identical sorted reports.

## Accuracy checks

The reference was a saved strict-mode report from the previous implementation. Comparisons sorted the complete rows, preserving duplicate evidence and empty columns. The SHA-256 input is the sorted nonempty lines joined by LF without a trailing newline. Repeated-run hashes establish determinism. The reference comparison and independent checks below address correctness.

- All 2,963 Memechi records, 8,347 synthetic records and 44 demo records matched. Memechi yielded 423 internal edges, two cycles, 198 HTTP routes and two WebSocket routes. The synthetic input yielded 295 routes and ten client candidates with six resolved matches.
- The CPython scan produced 103,400 records, 9,694 edges and 23 cycles. Both versions skipped the same three non-UTF-8 test fixtures. Both included the same 105 oversized-evidence warnings. The dependency and cycle records matched.
- Only `test/test_compile.py` differed. The previous result marked a syntax error, counted 908 calls and omitted four classes. CPython 3.13.2 parsed the file and confirmed 904 calls under the scanner convention of excluding direct decorator calls. It also confirmed the class declarations at lines 2132, 2193, 2270 and 2593. The new report contains those four definitions and the corrected file record.
- Separate checks matched the saved reports for 103 Python test files and 531 files across Starlette, FastAPI, Pydantic, Alembic and SQLAlchemy. The checked-in tests include independently asserted examples and complete demo and synthetic report digests.

These checks cover the measured inputs. They do not establish full grammar coverage or guarantee accuracy on other repositories.

## Reproduce a v6 run

Use the [build instructions](../README.md#build) first. Node.js 24 was used for the harness. No npm install is required. Choose a new directory for the generated data, and a writable results directory outside the scanned tree.

```powershell
node tools/generate.cjs ../store
node tools/benchmark.cjs ../results py ../store 9 32
node tools/benchmark.cjs ../results demo examples/demo 9 32
node tools/benchmark.cjs ../results memechi ../memechi-backend 9 32
node tools/benchmark.cjs ../results lib C:\Python313\Lib 9 32 py
node tools/benchmark.cjs ../results lib64 C:\Python313\Lib 9 64 py
```

The library was CPython 3.13.2 for Windows with its tests installed. Local installation contents and line endings matter. The backend checkout was [Memechi at 315f42f](https://github.com/AliAhmadi-Software/memechi-backend/tree/315f42fbeb077adbeb894f31035c75cb3635b40179e6ae798f4500a3a5b813a4). No application code from either input is distributed here.

To compare exactly the same set of library files in a tar, include both successful and skipped paths. Use only a trusted report and input directory.

```powershell
Get-Content ../results/lib-fresh.tsv |
  Where-Object { $_ -match '^[FX]\t' } |
  ForEach-Object { $_.Split("`t")[1] } |
  Set-Content ../results/files.txt -Encoding utf8NoBOM
tar.exe -cf ../results/lib.tar --format ustar -C C:\Python313\Lib -T ../results/files.txt
node tools/benchmark.cjs ../results archive ../results/lib.tar 9 16 py ustar
```

Compare the `sha256` values in the JSON files. The harness also fails on any nonzero cache hits, unexpected worker counts, missing file records or changes between timed reports.
