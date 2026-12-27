# 18 soruluk set / Reproducible suite

~~~sh
node benchmarks/suite.mjs benchmarks/smoke.jsonl benchmarks/reasoning.jsonl > full.jsonl
node --test benchmarks/suite.test.mjs
~~~

12 yeni soruda saat dönüşümü, veri ayıklama, taşma, SQL, dilimleme ve ölçüm hesapları var. Terminaldeki SHA-256 değerini sonuçlarla birlikte kaydet. Çıktı için yeni bir dosya adı kullan.

The Node.js 20+ combiner checks IDs, normalizes field order and sends the digest to stderr. Feed the same full.jsonl to Local AI Tools eval or Local AI Benchmark with `--cases full.jsonl`. Compare identical digests and repeat counts. Exact text scoring can penalize an otherwise correct explanation.

## Genişletilmiş 42 soruluk v2.0 seti / Expanded 42-case v2.0 suite

- `smoke.jsonl` (6): arithmetic, formatting, Python, SQL baseline (unchanged)
- `reasoning.jsonl` (12): clock, bytes, overflow, joins, slicing, median, overlap, UTC (unchanged)
- `coding.jsonl` (12): bilingual Python, JavaScript, POSIX shell, SQL, regex, bitwise XOR, HTTP status, JSON
- `turkish.jsonl` (12): Turkish vowel harmony, consonant softening, locative suffix, `I`/`İ`/`ı`/`i` casing, antonym, counting, word problem, ordering

~~~sh
# Validate every JSONL suite strictly against the exact-case schema
node benchmarks/suite.mjs --validate

# Combine all 42 cases deterministically
node benchmarks/suite.mjs \
  benchmarks/smoke.jsonl \
  benchmarks/reasoning.jsonl \
  benchmarks/coding.jsonl \
  benchmarks/turkish.jsonl > full-42.jsonl
~~~

`smoke.jsonl` + `reasoning.jsonl` çıktı özeti korunmuştur: `18 cases · SHA256 595e2fe28ea6eb7713933773f6e941b9d16713f3d388fc8fafe94d657693b45d`.

The combined 18-case baseline digest remains unchanged (`595e2fe28ea6eb7713933773f6e941b9d16713f3d388fc8fafe94d657693b45d`).
