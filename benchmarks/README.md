# 18 soruluk set / Reproducible suite

~~~sh
node benchmarks/suite.mjs benchmarks/smoke.jsonl benchmarks/reasoning.jsonl > full.jsonl
node --test benchmarks/suite.test.mjs
~~~

12 yeni soruda saat dönüşümü, veri ayıklama, taşma, SQL, dilimleme ve ölçüm hesapları var. Terminaldeki SHA-256 değerini sonuçlarla birlikte kaydet. Çıktı için yeni bir dosya adı kullan.

The Node.js 20+ combiner checks IDs, normalizes field order and sends the digest to stderr. Feed the same full.jsonl to Local AI Tools eval or Local AI Benchmark with `--cases full.jsonl`. Compare identical digests and repeat counts. Exact text scoring can penalize an otherwise correct explanation.
