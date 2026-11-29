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
