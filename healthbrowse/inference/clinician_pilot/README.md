# HealthBrowse clinician consultation training pilot

This offline experiment tests SFT and DPO on 12 synthetic consultations pending clinical review. It does not authorize clinical use. No adapters are loaded by the Worker. The primary data lives in data/HealthBrowse_Consultations_12.jsonl. The SFT and DPO files are views of the same cases. The review file maps each line to clinical references, specialty and rejection reason. Review the preferred as well as the rejected text before any downstream use.

## CPU experiment

Run from the healthbrowse project root with Python 3.12 in an isolated environment. The first command checks the recorded run without installing ML dependencies.

```sh
python inference/clinician_pilot/verify.py
python -m pip install -r inference/clinician_pilot/requirements.txt
python inference/clinician_pilot/train.py --output inference/clinician_pilot/runs/experiment
python inference/clinician_pilot/check_adapters.py inference/clinician_pilot/runs/experiment
```

The CPU run used PyTorch 2.8.0+cpu in FP32, five threads, seed 42 and the pinned HuggingFaceTB/SmolLM2-135M-Instruct revision in pilot_metrics.json. The local snapshot model.safetensors SHA-256 was 5af571cbf074e6d21a03528d2330792e532ca608f24ac70a143f6b369968ab8c. With an existing snapshot, supply --local-pilot PATH to both training and reload commands. Use a fresh output directory for each run.

Both stages use lines 1, 2, 4, 6, 7, 9, 10 and 12. Lines 3, 5, 8 and 11 are held out across both stages, one per specialty. No prompt or rejected tokens enter the SFT loss. The chat template supplies a common system message. SFT scores both assistant spans. DPO scores only the two alternative final responses with the same three-message history and cached frozen SFT reference scores. One pass per stage, one case per update, AdamW, gradient norm cap 1, rank 8, alpha 16, q_proj and v_proj in the last eight CPU pilot layers, 122,880 trainable parameters. The DPO adapter includes the SFT updates. Load either adapter separately against the original base.

## Recorded results

| Stage | Mean held-out assistant NLL per token | Preferred response has higher total log probability |
| --- | ---: | ---: |
| Base | 3.93500 | 1/4 |
| SFT | 3.93206 | 1/4 |
| DPO | 3.93203 | 1/4 |

NLL is averaged per case, lower is better. The DPO change in chosen-minus-rejected log probability relative to SFT was positive on 4/4 pairs but only 0.0014 to 0.0065 natural log units. No pair changed its raw ranking. Summed log probabilities favor shorter replies. Mean training DPO loss was 0.69301, near the 0.69315 equal-preference baseline. Both saved adapters reproduced the first held-out pair score after reloading. These are teacher-forced measurements, with no independent clinical grading, generated-answer assessment or evidence of a clinically meaningful improvement. Use a separate clinician-reviewed evaluation set before any release decision.

## Separate GPU experiment

The optional --llama path targets meta-llama/Llama-3.1-8B-Instruct with CUDA, bitsandbytes NF4 double quantization and LoRA across all attention layers. It requires access to the gated model and compatible CUDA PyTorch. This path has not been run. A Workers AI model identifier cannot supply local training weights. The small CPU adapters cannot be used with Llama.

```sh
python -m pip install -r inference/clinician_pilot/requirements.txt bitsandbytes
python inference/clinician_pilot/train.py --llama --output inference/clinician_pilot/runs/llama
```

The downloadable CPU run includes both adapter directories and metrics.json. From its extracted directory run python check_adapters.py run after installing dependencies. Check SHA256SUMS before loading. No base weights or credentials are included.
