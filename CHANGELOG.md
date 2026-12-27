# Changelog

All notable changes to `ollama-models` are documented in this file.

## [2.0.0] - 2026-12-27

### Added
- **Structured Model Catalog (`catalog.json`, `catalog.mjs`):** Complete JSON inventory of the 11 November 29, 2026 snapshot models with parameters, quantization (with inference flags), family, Ollama-reported size, default context metadata, capabilities, local-alias links, estimated GQA KV-cache profiles, notes, and missing documented defaults (`qwen2.5-coder:7b`).
- **Catalog CLI:** `list` (filter by `--family`, `--quant`, `--task`, `--max-size`, `--json`), `show`, and `verify-readme` (keeps `catalog.json` strictly aligned with the `README.md` snapshot table).
- **VRAM & KV-Cache Calculator (`vram.mjs`, `catalog.mjs vram`):** Zero-dependency estimator computing weights + llama.cpp block-accurate KV cache (`f16`, `q8_0`, `q4_0`) + context-scaled runtime overhead across arbitrary context lengths (`4k`–`256k+`), flagging `fits`, `tight`, and `partial-offload` with estimated GPU residency percentage and manual `--layers`/`--kv-heads`/`--head-dim` overrides.
- **Hardware-Tier Recommender (`recommend.mjs`, `catalog.mjs recommend`):** Ranks models for `--vram <GB>` and `--task <coding|reasoning|turkish|general|fast>` with transparent score breakdown, rationale, `--unique` alias deduplication, `--include-offload`, and KV-quantization downsizing tips.
- **Offline Sync & Diff CLI (`sync.mjs`):** Parses `ollama list` text tables and `/api/tags` JSON snapshots from files or stdin with zero live-server requirement, reports added/removed/size-changed/unchanged diffs (with `--tolerance` and `--fail-on-diff`), and exports updated Markdown snapshot tables or updated `catalog.json` files with inferred metadata for newly discovered models.
- **Expanded Benchmark Suites:** Added `benchmarks/coding.jsonl` (12 bilingual coding/SQL/shell/regex/bitwise/HTTP/JSON exact-match cases) and `benchmarks/turkish.jsonl` (12 Turkish grammar, `I`/`İ`/`ı`/`i` casing, antonym, word-problem, and logic cases), bringing the combined suite to 42 cases.
- **Suite Validation (`benchmarks/suite.mjs --validate`):** Added `validateSuite()` and `--validate` / `--json` CLI mode checking all benchmark JSONLs against the strict exact-case schema while keeping `combine()` 100% backward-compatible.
- **Manifest & Tests:** Added zero-dependency `package.json` (`engines.node >= 20`) and comprehensive `node --test` coverage across `test/catalog.test.mjs`, `test/vram.test.mjs`, `test/recommend.test.mjs`, `test/sync.test.mjs`, and `benchmarks/suite.test.mjs`, plus offline fixtures under `test/fixtures/`.
- **CI Workflow:** Expanded `.github/workflows/ci.yml` to test on Node 20 and 22, run all tests, validate benchmark suites, verify `catalog.json` vs `README.md`, and run CLI smoke checks.

### Preserved
- Original `README.md` November 29, 2026 model snapshot table and TR/EN comparison guide remain intact.
- `benchmarks/smoke.jsonl` and `benchmarks/reasoning.jsonl` are unchanged (`18 cases · SHA256 595e2fe28ea6eb7713933773f6e941b9d16713f3d388fc8fafe94d657693b45d`).

## [1.0.0] - 2026-12-26

### Added
- Snapshot table of 11 local Ollama model tags (`README.md`), MIT license, bilingual comparison guide, `benchmarks/smoke.jsonl` (6 cases), `benchmarks/reasoning.jsonl` (12 cases), `benchmarks/suite.mjs` deterministic combiner/fingerprinter, JSONL schema validation tests, and initial GitHub Actions CI.
