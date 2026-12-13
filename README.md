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
