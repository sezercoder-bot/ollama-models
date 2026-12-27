# Ollama Models

A snapshot of the model tags installed on my local Ollama server on **November 29, 2026**. I keep the exact tags and sizes here so I can identify the model used in a future experiment. Several entries are locally named tags.

| Installed tag | Size |
| --- | ---: |
| `hf.co/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive:Q4_K_M` | 3.4 GB |
| `qwen35-9b-kodcu:latest` | 6.5 GB |
| `fable-27b:iq3-m` | 14 GB |
| `qwen38-27b-uncensored-aggressive-131072:latest` | 13 GB |
| `bimo-7b-cyberagent-32768:latest` | 4.7 GB |
| `qwen35-9b-uncensored-aggressive-262144:latest` | 6.5 GB |
| `hf.co/HauhauCS/Qwen3.8-27B-Uncensored-HauhauCS-Aggressive-MTP-GGUF:IQ3_M` | 13 GB |
| `hf.co/mradermacher/Bimo-7B-CyberAgent-GGUF:Q4_K_M` | 4.7 GB |
| `hf.co/HauhauCS/Qwen3.5-9B-Uncensored-HauhauCS-Aggressive:Q4_K_M` | 6.5 GB |
| `gemma4-e4b-uncensored-aggressive-131072:latest` | 6.3 GB |
| `hf.co/HauhauCS/Gemma-4-E4B-Uncensored-HauhauCS-Aggressive:Q4_K_M` | 6.3 GB |

To get the inventory from another machine, run `ollama list` there. Sizes above are the values reported by Ollama.

The [Local Ollama Assistant](https://github.com/sezercoder-bot/local-ollama-agent) documents `qwen2.5-coder:7b` as its default model. It was absent from this machine’s installed-model snapshot.

## Compare two models / İki modeli karşılaştır

Use [Local AI Tools](https://github.com/sezercoder-bot/local-ai-tools) and the [smoke cases](benchmarks/smoke.jsonl) in this repository to check response accuracy and latency. The cases cover simple arithmetic, exact formatting, and Python and SQL reasoning. They check visible text with exact matches and serve as a quick baseline for comparing settings.

Yanıt doğruluğunu ve gecikmeyi karşılaştırmak için [Local AI Tools](https://github.com/sezercoder-bot/local-ai-tools) ile bu depodaki [deneme senaryolarını](benchmarks/smoke.jsonl) kullan. Basit hesap, çıktı biçimi, Python ve SQL sorularında görünür yanıtı beklenen metinle karşılaştır.

### Run / Çalıştır

Start Ollama, run the following from this repository’s root in a POSIX shell, and replace `MODEL_A` and `MODEL_B` with two full tags from `ollama list`.

Ollama’yı başlat. Komutları depo kökünde Bash gibi bir POSIX kabuğunda çalıştır ve `MODEL_A` ile `MODEL_B` yerine `ollama list` çıktısından iki tam model etiketi yaz.

```sh
git clone https://github.com/sezercoder-bot/local-ai-tools ../local-ai-tools
ollama list

python3 ../local-ai-tools/local_ai_tools.py compare MODEL_A MODEL_B --max-tokens 64 \
  --prompt "Return only the number of seconds in 3 minutes." --output latency.md
python3 ../local-ai-tools/local_ai_tools.py eval MODEL_A benchmarks/smoke.jsonl --max-tokens 64 --output model-a.md
python3 ../local-ai-tools/local_ai_tools.py eval MODEL_B benchmarks/smoke.jsonl --max-tokens 64 --output model-b.md
```

The `eval` command writes its report and returns exit code `3` if any case fails. Save reports from separate runs with distinct names. The time to first visible text includes request overhead and may include model loading. Record warm and cold runs separately. For warm runs, warm up each model with the same short prompt and confirm its residency before recording results. Compare medians from at least three runs per model under the same conditions. When `compare --help` lists `--repeat`, add `--warmup --repeat 3` to the comparison command to automate this step.

Bir senaryo başarısız olursa `eval` raporu yazar ve `3` çıkış kodu döndürür. Her çalıştırmanın raporuna ayrı bir ad ver. İlk görünür metne kadar geçen süre istek maliyetini ve gerektiğinde modelin yüklenme süresini içerir. Soğuk ve sıcak çalıştırmaları ayrı kaydet. Sıcak ölçümden önce her modeli aynı kısa istemle çalıştırıp modelin bellekte olduğunu doğrula. Aynı koşullarda en az üç ölçüm alıp medyanları karşılaştır. `compare --help` çıktısında `--repeat` varsa karşılaştırma komutuna `--warmup --repeat 3` ekleyerek bu adımı otomatikleştirebilirsin.

### Results / Sonuçlar

Record the date, operating system, Ollama version, CPU, GPU, total RAM and VRAM, and the effective context size. Use the same prompt and generation limit for every timed run.

Tarihi, işletim sistemini, Ollama sürümünü, işlemciyi, ekran kartını, toplam RAM ve VRAM’i ve etkin bağlam boyutunu kaydet. Her süre ölçümünde aynı istemi ve çıktı sınırını kullan.

| Model tag / Etiket | Quantization / Nicemleme | Cold or warm / Soğuk veya sıcak | First visible text / İlk metin (s) | Total / Toplam (s) | Cases passed / Geçen senaryo |
| --- | --- | --- | ---: | ---: | ---: |
| MODEL_A | … | … | … | … | … / 6 |
| MODEL_B | … | … | … | … | … / 6 |

---

## v2.0.0 Local Model Toolkit / Yerel Model Araç Seti

Zero external dependencies — Node.js 20+ built-ins only. All tools run completely offline without needing a live Ollama daemon.

Sıfır harici bağımlılık — yalnızca Node.js 20+ yerleşik modülleri. Tüm araçlar çalışan bir Ollama sunucusuna ihtiyaç duymadan tamamen çevrimdışı çalışır.

### 1. Structured Catalog / Yapılandırılmış Katalog (`catalog.json`, `catalog.mjs`)

Inspect, filter, and verify the November 29, 2026 inventory against this README snapshot table. Fields include `params`, `quantization` (`quantization_inferred`), `family`, `size_gb`, `context_default`, `capabilities`, `alias_of`, estimated GQA `kv_profile`, and `notes`.

29 Kasım 2026 envanterini filtrele, ayrıntılarını görüntüle ve bu README tablosuyla tutarlılığını doğrula.

```sh
node catalog.mjs list
node catalog.mjs list --family qwen3.5 --task coding --max-size 7
node catalog.mjs show qwen35-9b-kodcu
node catalog.mjs verify-readme
```

### 2. VRAM & KV-Cache Calculator / VRAM ve KV-Önbellek Hesaplayıcı

Estimates `weights + KV cache + runtime overhead` across context lengths (`4k`–`256k+`) and llama.cpp block-accurate KV quant modes (`f16`, `q8_0`, `q4_0`). Flags `fits`, `tight` (< 1 GB margin), or `partial-offload` with estimated GPU residency %.

Farklı bağlam uzunlukları (`4k`–`256k+`) ve KV nicemleme kipleri (`f16`, `q8_0`, `q4_0`) için ağırlık + KV önbellek + çalışma zamanı ek yükünü hesaplar; VRAM içine sığıp sığmadığını veya kısmi CPU aktarımını (offload) işaretler.

```sh
node catalog.mjs vram qwen38-27b --context 4k,32k,131072 --kv-quant f16,q8_0,q4_0 --vram 24
node catalog.mjs vram --all --context 8k --vram 12
node catalog.mjs vram kodcu --context 32k --layers 32 --kv-heads 8 --head-dim 128 --vram 16 --json
```

> **Note / Not:** Because local GGUF headers and Modelfiles are not stored in this repo, `kv_profile` values in `catalog.json` are conservative scale-based estimates (`estimated-by-scale`). Override them with `--layers`, `--kv-heads`, and `--head-dim` when exact metadata is available. KV-cache bytes convert via `1024^3` (GiB), while Ollama's reported `size_gb` is treated conservatively as GiB-equivalent headroom.

### 3. Hardware-Tier Recommender / Donanım Seviyesi Öneri Aracı

Ranks compatible models for a target VRAM budget and task (`coding`, `reasoning`, `turkish`, `general`, `fast`) with transparent scoring, rationale, and KV-quantization downsizing tips when a model narrowly misses the budget.

Hedef VRAM bütçesi ve görev türü (`coding`, `reasoning`, `turkish`, `general`, `fast`) için uygun modelleri şeffaf puanlama, gerekçe ve KV nicemleme önerileriyle sıralar.

```sh
node catalog.mjs recommend --vram 12 --task coding --context 8k
node catalog.mjs recommend --vram 24 --task turkish --context 32k --kv-quant q8_0 --unique
node catalog.mjs recommend --vram 8 --task fast --context 4k --json
```

### 4. Offline Sync & Diff Tool / Çevrimdışı Senkronizasyon ve Fark Aracı (`sync.mjs`)

Parses `ollama list` CLI output or `/api/tags` JSON snapshots from a file or stdin, reports added/removed/size-changed/unchanged diffs, and optionally emits an updated Markdown snapshot table or `catalog.json`.

`ollama list` metin çıktısını veya `/api/tags` JSON anlık görüntüsünü dosya ya da stdin üzerinden okuyarak eklenen, kaldırılan ve boyutu değişen modelleri listeler; istenirse güncel Markdown tablosu veya `catalog.json` üretir.

```sh
# Compare offline fixtures / Çevrimdışı örnek dosyalarla karşılaştır
node sync.mjs --input test/fixtures/ollama-list-sample.txt
node sync.mjs --input test/fixtures/api-tags-sample.json --json

# Pipe directly from Ollama on another machine / Başka makineden doğrudan aktar
ollama list | node sync.mjs --stdin
curl -s http://localhost:11434/api/tags | node sync.mjs --stdin --format-out markdown
curl -s http://localhost:11434/api/tags | node sync.mjs --stdin --format-out catalog --date 2026-12-27 --output catalog.next.json

# Fail CI on inventory drift (exit code 2) / Fark varsa 2 çıkış kodu döndür
node sync.mjs --input test/fixtures/ollama-list-sample.txt --fail-on-diff
```

### 5. Expanded Benchmark Suites & Validation / Genişletilmiş Test Setleri

Alongside the unchanged `smoke.jsonl` (6) and `reasoning.jsonl` (12), v2.0.0 adds `coding.jsonl` (12) and `turkish.jsonl` (12) for 42 deterministic exact-match cases total. See [`benchmarks/README.md`](benchmarks/README.md).

Mevcut `smoke.jsonl` (6) ve `reasoning.jsonl` (12) korunarak `coding.jsonl` (12) ve `turkish.jsonl` (12) eklendi (toplam 42 kesin eşleşmeli soru). Ayrıntılar için [`benchmarks/README.md`](benchmarks/README.md).

```sh
node benchmarks/suite.mjs --validate
node benchmarks/suite.mjs benchmarks/smoke.jsonl benchmarks/reasoning.jsonl benchmarks/coding.jsonl benchmarks/turkish.jsonl > full-42.jsonl
```

### Tests / Testler

```sh
npm test                  # runs node --test benchmarks/suite.test.mjs test/*.test.mjs
npm run verify            # tests + README snapshot verification + benchmark schema validation
```

See [`CHANGELOG.md`](CHANGELOG.md) for the full release history.

