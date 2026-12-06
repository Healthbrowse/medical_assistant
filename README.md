# HealthBrowse AI — Final Project Code Base

**University of San Diego · M.S. in Applied Artificial Intelligence · Capstone project** 

**A note of thanks to Shiley-Marcos School of Engineering and our professors Dr. Ibrahim Tarshizi (etarshizi@sandiego.edu), Professor Haisav Chokshi (hchokshi@sandiego.edu), Professor Azka Wani (aazka@sandiego.edu) with their kind help and guidance. We are glad that this project is a success.**

HealthBrowse AI is an educational medical information and research platform that combines a source-cited medical browser with **Buddy**, a contextual conversational assistant. It offers **General** and **Clinicians** reading modes and investigates how retrieval, model adaptation, source checking, and clear uncertainty can improve medical information access.

This repository contains the HealthBrowse application, its independent model research, and the earlier MedQuAD/FastAPI/Streamlit project. This README maps the six required code areas to their implementations and recorded evidence. **Code being present, a training run completing, and a model being suitable for deployment are different findings.** The status descriptions below preserve that distinction.

| Repository information | Details |
| --- | --- |
| Repository | [Healthbrowse/medical_assistant](https://github.com/Healthbrowse/medical_assistant) |
| Access at documentation review | Public; an instructor can inspect the repository without a collaborator invitation. If visibility changes, grant instructor access before submission. |
| Reviewed code | [`main` at `7a8e9cb87310ae48467981e1cdcd5cc3d5ecec18`](https://github.com/Healthbrowse/medical_assistant/tree/7a8e9cb87310ae48467981e1cdcd5cc3d5ecec18), 6 December 2026 |
| HealthBrowse principal contributors | Abhay Srivastav, Chandra Mouli Mudumba and Farhath Bhat |
| Submission status | The code and evidence are indexed below. Outstanding reproducibility and completed-code requirements are listed in [Submission readiness](#submission-readiness). A final submission tag has not been established by this documentation review. |

The prototype has not been clinically validated and is not a diagnostic system. Automated checks, source citations, model-generated review, and clinician-access controls do not establish medical accuracy.

## Reviewer navigation

1. [Deliverable 2 coverage](#deliverable-2-coverage): locate all six required code areas.
2. [Methods and code walkthrough](#methods-and-code-walkthrough): follow data preparation through analysis.
3. [Recorded results and discussion](#recorded-results-and-discussion): inspect observed outcomes and limitations.
4. [Installation and reproduction](#installation-and-reproduction): understand environments, inputs, commands, and outputs.
5. [Repository overview](#repository-overview) and [Complete file inventory](#complete-file-inventory): identify each tracked file.
6. [Documentation and collaboration](#documentation-and-collaboration) and [Submission readiness](#submission-readiness): review the remaining submission requirements.

## Deliverable 2 coverage

The supplied assignment requires documented, completed code for **Data Cleaning; Exploratory Data Analysis; Model/Pipeline Design and Building; Model Training; Model Optimization; and Model/Pipeline Analysis and Discussion**. It also requires GitHub access, a README describing the repository files, and comments throughout the code. The assignment gives 200 points for the deliverable as a whole; no per-section allocation is assumed here.

**Status terms:** *Implementation present* means inspectable source exists; *recorded execution* means saved outputs or reports document a run; *experimental* means effectiveness or integration remains under evaluation; *planned* means the proposed work is not established as implemented. None of these labels alone certifies final submission readiness.

| Required area | Code and notebooks | Recorded evidence and scope |
| --- | --- | --- |
| **Data Cleaning** | [MedQuAD preprocessing](src/data/preprocessing.py), [file discovery](src/data/load_data.py), [format loaders](src/data/loaders/), [research-data preparation](healthbrowse/inference/prepare_research_data.py), [model-lab validation](healthbrowse_model_lab/hb_model_lab/data.py) | [Historical cleaning/EDA notebook](notebooks/test.ipynb) records 16,412 raw rows becoming 16,359 cleaned Q&A rows. Research adapters use separate preparation and validation; these counts are not their training-set sizes. |
| **Exploratory Data Analysis** | [EDA functions and plots](src/data/eda.py), [cleaning/EDA notebook](notebooks/test.ipynb), [feature/token analysis](features/feature_engineering.py) | Saved summaries and figures cover missingness, duplication, question/answer length, sources, focus areas, and outliers. [Data-quality report](monitoring/reports/medquad_data_quality_report.json) describes the later retrieval-passage corpus. |
| **Model/Pipeline Design and Building** | [Feature construction](features/feature_engineering.py), [grouped splits](features/data_splitting.py), [RAG construction notebook](notebooks/rag_s3_test.ipynb), [Worker routes](healthbrowse/worker/routes.mjs), [model API](healthbrowse/server/model-api.mjs), [provider routing](healthbrowse/server/model-provider.mjs), [citation checks](healthbrowse/server/model-cited.mjs) | Historical embeddings/FAISS construction has saved notebook outputs. The application implements retrieval, configured generation, source checks, fallbacks, and audience-specific presentation. Application code and model research are separate workflows. |
| **Model Training** | [FLAN-T5 trainer](models/train.py) and [launcher](models/run_training.py); [historical QLoRA trainer](healthbrowse/inference/train_adapter.py) and [Colab notebook](healthbrowse/inference/HealthBrowse_Llama_QLoRA_Colab.ipynb); [model-lab SFT](healthbrowse_model_lab/hb_model_lab/training.py) and [DPO](healthbrowse_model_lab/hb_model_lab/dpo.py); [corrected NNDSS notebook](healthbrowse/inference/nndss/HealthBrowse_DeepSeek_8B_Corrected_Kaggle.ipynb) | [Historical Llama release manifest](healthbrowse/inference/releases/llama3-general-research-002.json) documents completed training with negative downstream evaluation. [NNDSS metrics](healthbrowse/inference/nndss/results/deepseek-8b-corrected/validation_metrics.json) document a separate completed classification experiment. Completed FLAN fine-tuning and a newly completed model-lab SFT/DPO candidate are not established by the reviewed evidence. |
| **Model Optimization** | [Reranking comparison](notebooks/rag_retrieval_evaluation.ipynb), [QLoRA training](healthbrowse/inference/train_adapter.py), [model-lab configuration](healthbrowse_model_lab/configs/llama3-8b-qlora.json), [DPO implementation](healthbrowse_model_lab/hb_model_lab/dpo.py), [grounded evaluation](healthbrowse/inference/run_grounded_pipeline.py) | Recorded comparisons include mixed retrieval results, unsuccessful application acceptance after adapter training, and a simpler surveillance baseline outperforming the adapter. Configuration or quantization alone is not evidence of improved accuracy. |
| **Model/Pipeline Analysis and Discussion** | [Retrieval evaluation notebook](notebooks/rag_retrieval_evaluation.ipynb), [adapter evaluation](healthbrowse/inference/evaluate_adapter.py), [grounded audit](healthbrowse/inference/audit_grounded_evaluation.py), [model-lab evaluator](healthbrowse_model_lab/hb_model_lab/evaluation.py), [QA](healthbrowse/qa/), [monitoring reports](monitoring/reports/) | [Grounded-v2 report](healthbrowse/inference/releases/llama3-general-research-002-grounded-v2-evaluation.md), [FLAN output review](monitoring/reports/medquad_model_output_quality_report.json), and [NNDSS comparison](healthbrowse/inference/nndss/README.md) support the results and limitations below. Software tests are documented separately from medical-quality evaluation. |

## Project scope and current architecture

### Application behavior

The medical browser retrieves source material, produces an answer through a configured provider when available, and exposes citations and evidence gaps. General mode uses plain language; Clinicians mode uses clinical terminology and a more detailed evidence discussion. Buddy supports contextual follow-ups, document questions, and six-deck topic exploration. A reading-mode selection controls presentation; separate server-side checks govern restricted research and imaging features.

The current application is implemented in **HTML/CSS/JavaScript**, with **Cloudflare Worker routes** and a **Node.js standalone adapter**. **Supabase Auth** supplies identities; **D1** supports the hosted workspace, with separately configured SQLite persistence for local operation. The top-level **FastAPI/Streamlit** application belongs to the earlier MedQuAD project. The separate model lab also has a FastAPI research service. These facts should not be confused with the React/FastAPI application migration proposed in the [November architecture plan](healthbrowse/docs/capstone/ARCHITECTURE.md).

```mermaid
flowchart TD
    UI["Browser and Buddy"] --> Gate["Session, audience and query checks"]
    Gate --> Retrieve["Retrieve relevant evidence"]
    Corpus["Bundled source snapshots"] --> Retrieve
    Live["Configured live sources"] --> Retrieve
    Files["Buddy attachment evidence"] --> Retrieve
    Retrieve --> Generate["Configured model route"]
    Generate --> Review["Output and source-support checks"]
    Review --> Answer["Cited answer with limitations"]
    Review --> Gap["Labeled excerpts or evidence gap"]
```

The diagram summarizes the application paths; it does not assert that every optional provider is configured or available. See [retrieval](healthbrowse/server/live-evidence.mjs), [document evidence](healthbrowse/server/document-evidence.mjs), [account storage](healthbrowse/docs/WORKSPACE.md), and [answer/safety policy](healthbrowse/docs/answer-and-safety-policy.md).

### Model configuration versus training

The reviewed [Wrangler configuration](healthbrowse/wrangler.jsonc) selects `MODEL_PROVIDER=sarvam` and `SARVAM_MODEL=deepseekv4.1-flash-1017` for production. Its disabled-model list excludes several older DeepSeek and Workers AI routes. The [environment example](healthbrowse/.env.example) still describes an older DeepSeek profile; it is a configuration template, not a reliable statement of the current production default. Provider selection, credentials, server bindings, and disabled-model rules determine which choices are available.

General users can additionally select **Llama 3.3 70B · Cloudflare** (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) in Browser and Buddy on production and staging when the `AI` binding is available and the model is not disabled. This is an optional choice; Sarvam remains the production default, and the 70B option is not offered to Clinicians.

[Provider code](healthbrowse/server/model-provider.mjs) also contains configurable routes for other hosted models, OpenBioLLM research, and an operator-hosted Llama service. The presence of a route or an enabled flag does not prove live provider health. `GET /api/ai/status` reports configuration; a successful response and its actual `model`/`reviewModel` fields are needed to establish which provider served a request. The historical research adapter is not established as the active public generator.

Calling a hosted pretrained model, changing a prompt, or registering pretrained weights is **inference or integration**, not a completed model-training experiment. The training evidence is described explicitly below.

## Methods and code walkthrough

### 1. Data Cleaning

The earlier MedQuAD path discovers input files with [load_data.py](src/data/load_data.py) and parses supported formats through [src/data/loaders](src/data/loaders/). Discovery itself does not parse the dataset. [preprocessing.py](src/data/preprocessing.py) normalizes column names and whitespace, removes all-null rows and exact duplicate rows, drops missing/empty questions or answers, fills missing focus metadata, and returns cleaning counts.

The saved [cleaning notebook](notebooks/test.ipynb) reports **48 duplicate rows and five rows missing answers removed**, leaving **16,359 Q&A pairs** from a historical **16,412-row tabular subset**; 14 missing focus areas were filled. This is not a count of the entire upstream MedQuAD collection. Duplicate removal precedes whitespace normalization in the current function, so newly equivalent cleaned rows are not guaranteed to be deduplicated again.

For retrieval, [rag_s3_test.ipynb](notebooks/rag_s3_test.ipynb) removes exact validation/test questions and normalized exact answer matches before passage preparation. Its recorded sequence is:

| Historical processing stage | Records |
| --- | ---: |
| Cleaned Q&A subset | 16,359 |
| After excluding exact evaluation questions | 16,214 |
| After excluding normalized exact evaluation answers | 15,864 |
| Final retrieval passages after chunking and token refinement | 38,544 |

Passages are chunks, not additional unique Q&A examples. Exact-match exclusions reduce direct overlap but do not establish semantic or topic independence.

The historical Llama path uses [prepare_research_data.py](healthbrowse/inference/prepare_research_data.py) to form attributed source-extraction examples and deterministic source-grouped splits. The separate model lab uses [data.py](healthbrowse_model_lab/hb_model_lab/data.py) and [preferences.py](healthbrowse_model_lab/hb_model_lab/preferences.py) to validate review markers, source permissions, schemas, and overlap. NNDSS uses its own [prepare.py](healthbrowse/inference/nndss/prepare.py) for aggregate surveillance observations, date alignment, flags, and chronological partitions. These pipelines have different schemas and purposes; their record counts must not be combined.

### 2. Exploratory Data Analysis

[eda.py](src/data/eda.py) provides dataset summaries and plotting functions for question/answer lengths, source and focus-area distributions, repeated questions, multiple answers per question, and length outliers. `run_eda` returns analysis objects; the [historical notebook](notebooks/test.ipynb) contains saved summaries and figures.

[feature_engineering.py](features/feature_engineering.py) constructs input/target text and measures untruncated token lengths and potential truncation at the FLAN training limits. The [retrieval data-quality report](monitoring/reports/medquad_data_quality_report.json) records **38,544 passages**, zero duplicate rows and missing monitored values, a mean token length of **149.21**, median **163**, and maximum **240**. These checks concern that saved passage corpus and do not prove medical correctness or all-source coverage.

### 3. Model/Pipeline Design and Building

The repository contains three related but distinct implementations:

| Track | Construction and design |
| --- | --- |
| Earlier MedQuAD research | [Feature engineering](features/feature_engineering.py) creates `input_text` and `target_text`; [data splitting](features/data_splitting.py) uses two seeded question-grouped splits with default 80/10/10 group proportions; [RAG notebook](notebooks/rag_s3_test.ipynb) constructs normalized `all-MiniLM-L6-v2` embeddings and a 384-dimensional FAISS inner-product index. Actual row proportions can differ from group proportions. |
| HealthBrowse application | [Worker routing](healthbrowse/worker/routes.mjs), [model orchestration](healthbrowse/server/model-api.mjs), [live evidence](healthbrowse/server/live-evidence.mjs), [provider configuration](healthbrowse/server/model-provider.mjs), and [cited-answer checking](healthbrowse/server/model-cited.mjs) connect the browser/Buddy experience to retrieved evidence and configured inference. |
| Independent model lab | [Contracts](healthbrowse_model_lab/hb_model_lab/contracts.py), [prompts](healthbrowse_model_lab/hb_model_lab/prompts.py), [retrieval](healthbrowse_model_lab/hb_model_lab/retrieval.py), [runtime](healthbrowse_model_lab/hb_model_lab/runtime.py), and [API](healthbrowse_model_lab/hb_model_lab/api.py) support isolated adapter research with General and Clinicians inputs. |

The proposed trained neural reranker in the [capstone experiment plan](healthbrowse/docs/capstone/EXPERIMENT_PLAN.md) remains a plan in the reviewed evidence. Applying an existing cross-encoder in a notebook does not demonstrate training that proposed reranker.

### 4. Model Training

| Training track | Implementation | What is established |
| --- | --- | --- |
| FLAN-T5 Small | [train.py](models/train.py), [run_training.py](models/run_training.py), and [model notebook](notebooks/model_test.ipynb) | A real `Seq2SeqTrainer` path and model/tokenizer saving exist. The notebook defers actual training and leaves later evaluation/results sections unfinished. The saved FLAN batch outputs belong to a pretrained baseline. |
| Historical Llama 3 8B QLoRA | [train_adapter.py](healthbrowse/inference/train_adapter.py), [Colab notebook](healthbrowse/inference/HealthBrowse_Llama_QLoRA_Colab.ipynb), and [release manifest](healthbrowse/inference/releases/llama3-general-research-002.json) | A completed run is recorded: **182 train / 21 validation / 25 test examples**, **1,139.94 seconds**, and **20,971,520 adapter parameters**. The export has a recorded checksum. The targets are unreviewed source-extraction/formatting examples, not clinician-authored reasoning supervision. Subsequent application evaluation was negative. |
| Independent model-lab SFT/QLoRA | [training.py](healthbrowse_model_lab/hb_model_lab/training.py) and [configuration](healthbrowse_model_lab/configs/llama3-8b-qlora.json) | Training implementation is present. The four training and four validation examples are fixtures; ordinary candidate training rejects example-only data. A newly completed candidate and medical-quality results are not established. |
| Independent model-lab DPO | [dpo.py](healthbrowse_model_lab/hb_model_lab/dpo.py), [preferences.py](healthbrowse_model_lab/hb_model_lab/preferences.py), and [CLI](healthbrowse_model_lab/hb_model_lab/cli.py) | Reviewed preferred/rejected pairs are supported. The implementation starts from the pinned pretrained base and creates a new adapter; the CLI does not initialize from an existing SFT adapter. A sequential SFT-to-DPO pipeline or completed human-feedback run is not claimed. |
| NNDSS DeepSeek 8B classification | [Corrected Kaggle notebook](healthbrowse/inference/nndss/HealthBrowse_DeepSeek_8B_Corrected_Kaggle.ipynb) and [saved metrics](healthbrowse/inference/nndss/results/deepseek-8b-corrected/validation_metrics.json) | A completed one-epoch run records **4,096 training rows**, **256 validation rows**, and **128 optimizer steps**. This is an aggregate surveillance classification experiment, separate from medical question answering. |

The historical adapter manifest pins the Llama base revision and training source commit. Exact reproduction needs the original data, configuration, and external adapter export; the weights are not committed. The newer model lab records dataset hashes and run manifests, but having manifest-writing code does not establish that a real candidate run has occurred. See [model-lab documentation](healthbrowse_model_lab/README.md) and [model card](healthbrowse_model_lab/MODEL_CARD.md).

### 5. Model Optimization

Optimization is represented by implemented mechanisms and by recorded comparisons:

- **Retrieval reranking:** [rag_retrieval_evaluation.ipynb](notebooks/rag_retrieval_evaluation.ipynb) compares FAISS with an existing cross-encoder. Its two evaluation views give mixed results, reported together below.
- **Parameter-efficient adaptation:** the historical trainer and model lab use quantized base weights with LoRA adapters. The [current lab configuration](healthbrowse_model_lab/configs/llama3-8b-qlora.json) sets rank 16, alpha 32, dropout 0.05, learning rate `1e-4`, two epochs, batch size 1, accumulation 8, maximum length 4,096, and seed 42. These are current configuration values, not a substitute for the historical run's recorded settings.
- **Preference optimization:** [DPO code](healthbrowse_model_lab/hb_model_lab/dpo.py) optimizes reviewed chosen/rejected pairs. Synthetic one-step smoke examples check mechanics; they are not evidence of genuine human preference supervision or improved medical performance.
- **Output and runtime constraints:** [structured output](healthbrowse/inference/structured_output.py), [grounded evaluation](healthbrowse/inference/run_grounded_pipeline.py), and the [grounded-v2 audit](healthbrowse/inference/releases/llama3-general-research-002-grounded-v2-evaluation.md) document completeness checks, source-support failures, deadlines, and retry-budget tradeoffs.
- **Baseline comparison:** the [corrected NNDSS experiment](healthbrowse/inference/nndss/README.md) compares an adapter against carry-forward and TF–IDF/logistic regression; the simpler carry-forward method performed best on the recorded validation sample.

No completed FLAN hyperparameter sweep, newly trained capstone reranker, or successful deployment-quality improvement is inferred from these mechanisms alone.

### 6. Model/Pipeline Analysis and Discussion

The repository includes evaluation code, saved predictions, machine-readable reports, and written error analysis. [evaluate_adapter.py](healthbrowse/inference/evaluate_adapter.py) supports base/adapter comparisons; [audit_evaluation.py](healthbrowse/inference/audit_evaluation.py) and [audit_grounded_evaluation.py](healthbrowse/inference/audit_grounded_evaluation.py) inspect exports; [model-lab evaluation](healthbrowse_model_lab/hb_model_lab/evaluation.py) produces software metrics and review material.

The model lab defines a draft **100-question benchmark across two audiences**, giving 200 intended cases. This is an evaluation design, not evidence of 200 completed predictions. Source support and medical correctness require independent review; JSON validity, citation membership, and passing tests are insufficient substitutes. The [evaluation protocol](healthbrowse_model_lab/EVALUATION.md) explains these boundaries.

## Recorded results and discussion

These are saved historical or experimental findings at the reviewed revision. They have not been rerun for this README change and should not be presented as current live-service benchmarks.

### MedQuAD retrieval

| Evaluation | FAISS | FAISS + pretrained cross-encoder | Interpretation |
| --- | ---: | ---: | --- |
| Focus Area Match@5, 50 validation questions | 82% | 74% | The reranker worsened this focus-area proxy. |
| Precision@5, selected 10-question manually graded subset, relevance grade at least 2 | 30% (15/50 results) | 42% (21/50 results) | More retrieved items crossed the chosen relevance threshold in this small subset. |
| Mean relevance grade on that subset | 1.24 | 1.18 | Average grade decreased despite the Precision@5 increase. |

Source: [retrieval evaluation notebook](notebooks/rag_retrieval_evaluation.ipynb). The manual subset includes selected regression and unchanged cases; it is not a representative clinical benchmark. A single improved threshold metric does not establish overall improvement.

### FLAN-T5 pretrained baseline

The [prediction file](inference/outputs/flan_t5_batch_predictions.json) and [output-quality review](monitoring/reports/medquad_model_output_quality_report.json) cover **five outputs from only two unique questions**: three were classified as factually incorrect and two as circular/uninformative. This is a small failure analysis, not a statistically meaningful accuracy estimate. Saving or registering this pretrained model in AWS did not turn it into a verified fine-tuned model.

### Historical Llama QLoRA application evaluation

The [grounded-v2 report](healthbrowse/inference/releases/llama3-general-research-002-grounded-v2-evaluation.md) records eight questions on each model route and six reviewer controls, for **22 records**.

| Measure | Base Llama | QLoRA adapter |
| --- | ---: | ---: |
| Accepted browser answers | 0/5 | 0/5 |
| Accepted Buddy answers under the old automated checks | 1/3 | 3/3 |
| Accepted Buddy answers containing unfinished text | 1/1 | 3/3 |
| Median browser elapsed time, including failures | 65.786 seconds | 120.038 seconds |

The reviewer falsely accepted **two of five negative controls**; its single positive control passed. All accepted Buddy drafts still contained unfinished text. The recorded decision was to keep this adapter/reviewer pair in research. Successful training and better formatting did not produce acceptable application answers. Later deterministic safeguards address observed defects, but their impact on GPU-generated answers is not established by this completed run.

### Corrected NNDSS validation experiment

The [metrics](healthbrowse/inference/nndss/results/deepseek-8b-corrected/validation_metrics.json) and [row-level predictions](healthbrowse/inference/nndss/results/deepseek-8b-corrected/validation_predictions.csv) record training years 2022–2024 and a 2025 validation sample, with 224 no-reported-case rows and 32 positive rows.

| Method | Macro F1 | Positive rows detected | False alarms among 224 no-reported-case rows |
| --- | ---: | ---: | ---: |
| Carry-forward | 0.7094 | 28/32 | 6/224 |
| DeepSeek 8B adapter | 0.5534 | 28/32 | 13/224 |
| TF–IDF logistic regression | 0.4478 | 29/32 | 48/224 |

The project retained carry-forward for this experiment. These are validation results from an aggregate surveillance task, not final test-set results, diagnostic performance, or HealthBrowse chatbot accuracy. The corrected notebook is the source for the recorded 128-step run; the older standalone [train.py](healthbrowse/inference/nndss/train.py) has different training-loop defaults.

### Lessons and limitations

The observed evidence supports four practical conclusions: compare against simple baselines; evaluate retrieval with more than one metric; judge completeness and source support in addition to output format; and measure end-to-end latency including failures. The historical source-extraction targets did not establish robust clinical reasoning. Exact-match split checks leave possible semantic overlap, selected development cases limit generalization, and automated support review can accept unsupported or incomplete answers.

The application includes safeguards and fallback behavior, but neither clinical effectiveness nor comprehensive emergency handling is established by the available software evidence. Broader independently reviewed evaluation remains necessary before stronger medical claims.

## Installation and reproduction

### A. Current HealthBrowse browser

Use **Git and Node.js 24**, as declared in [package.json](healthbrowse/package.json). From a terminal:

```sh
git clone https://github.com/Healthbrowse/medical_assistant.git
cd medical_assistant/healthbrowse
npm ci
npm run build
npm start
```

Open [http://localhost:8080](http://localhost:8080). The build creates the bundled Worker entry point used by [server/main.mjs](healthbrowse/server/main.mjs). The process reads environment variables; simply copying `.env.example` does not make `npm start` load that file automatically. Set the necessary variables in the process environment or use an environment-file loader supported by your runtime.

| Configuration | Purpose and requirement |
| --- | --- |
| `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (or legacy `SUPABASE_ANON_KEY`) | Configure sign-in using a project you control; follow [account setup](healthbrowse/docs/ACCOUNTS.md). |
| `MODEL_PROVIDER` and that provider's credential | Enable hosted generation. For the reviewed production profile, use `sarvam` with `SARVAM_API_KEY`; other routes have separate requirements. |
| `DB` binding or local `WORKSPACE_DB_PATH` | Enable workspace persistence. Local SQLite needs the documented migration step; it does not share production D1 data. |
| Optional provider/service bindings | Required only for the corresponding model, imaging, terminology, or notification feature; see the relevant subsystem documentation. |

Local workspace initialization is described in [WORKSPACE.md](healthbrowse/docs/WORKSPACE.md), including `node scripts/migrate-workspace.mjs` after configuring a local database path. Do not apply production migrations as part of ordinary local setup. Authentication, email delivery, live retrieval, and model inference require their own external configuration; installing dependencies alone does not enable them.

Keep credentials in an untracked local environment or secret manager. Never put service-role keys, API tokens, patient records, or SMTP passwords in committed notebooks, browser bundles, logs, or this README. Use synthetic/public examples for demonstrations.

### B. Earlier Python data and MedQuAD research

Use a separate Python environment from the Node application and model lab. The historical [requirements.txt](requirements.txt) is an existing dependency record, not a verified portable lockfile: some notebooks also import `boto3`, `sentence-transformers`, and `faiss`, which are not listed there, and it includes platform-specific packages. Record a compatible, pinned environment before claiming fresh-machine reproduction.

Recommended review/execution order:

1. Acquire the permitted historical MedQuAD tabular input and record its source/version/hash. Adapt the local paths in [test.ipynb](notebooks/test.ipynb), then run discovery/loading, `preprocess_data`, EDA, and plots.
2. Use [feature construction](features/feature_engineering.py), optional [development sampling](features/sampling.py), and [grouped splitting](features/data_splitting.py). Save the generated train/validation/test CSVs and split metadata. There is no single complete preprocessing CLI in the reviewed code.
3. For FLAN training, provide `data/processed/train.csv` and `data/processed/validation.csv` with `input_text` and `target_text` columns. From the repository root, the existing launcher is:

   ```sh
   python -m models.run_training
   ```

   This performs real training and may download base weights. The intended output is `artifacts/models/flan-t5-medquad`. Only after that checkpoint exists does `python -m models.prediction` have the required input. These generated paths are expected outputs, not checked-in completed artifacts.

4. For the historical RAG experiment, configure authorized input/local paths in [rag_s3_test.ipynb](notebooks/rag_s3_test.ipynb), construct the passage metadata/embeddings/index, and then use [rag_retrieval_evaluation.ipynb](notebooks/rag_retrieval_evaluation.ipynb) with frozen validation inputs.

Historical notebooks reference machine-specific directories and an S3 bucket. Those references are not an access grant. The instructor needs working data preparation or authorized artifact access; notebook outputs alone do not make the full experiment reproducible.

### C. Historical QLoRA reproduction

Start with the [Colab guide](healthbrowse/inference/colab-qlora.md), [training notebook](healthbrowse/inference/HealthBrowse_Llama_QLoRA_Colab.ipynb), [release manifest](healthbrowse/inference/releases/llama3-general-research-002.json), and [grounded-v2 report](healthbrowse/inference/releases/llama3-general-research-002-grounded-v2-evaluation.md). Use the experiment's recorded source commit, base revision, dataset hashes, and adapter checksum. Current defaults may differ from the original run.

The manifest records the adapter export but does not provide an instructor-accessible download URL. Supply the permitted export separately if exact reproduction is part of the submission. The negative evaluation is already recorded; repeating unchanged training is not evidence of a new improvement.

### D. Independent model lab

The lab has its own [pyproject.toml](healthbrowse_model_lab/pyproject.toml) and supports Python 3.11–3.13. From the repository root, in a dedicated Python environment:

```sh
cd healthbrowse_model_lab
python -m pip install -e '.[test]'
hb-model validate --train data/examples/train.jsonl --validation data/examples/validation.jsonl --examples
hb-model preflight
```

These commands validate example data and inspect dependencies/CUDA; they do not establish trained weights. Follow [DATASET.md](healthbrowse_model_lab/DATASET.md) to create independently reviewed training/validation files. The `data/curated/` paths in the lab guide are required future/local inputs, not tracked datasets. Real training and evaluation need authorized base-model access, the training extras, appropriate hardware, and recorded artifacts. See [SFT/DPO commands](healthbrowse_model_lab/README.md) and [evaluation procedure](healthbrowse_model_lab/EVALUATION.md). Running the lab does not deploy a model to Browser or Buddy.

### E. Verification commands and their scope

The commands below are available for a maintainer to run in the stated directory after installing that subsystem's dependencies. They were not executed for this documentation-only update.

| Directory | Command | What it checks |
| --- | --- | --- |
| `healthbrowse/` | `npm test` | Existing Node application regression suite. |
| `healthbrowse/` | `npm run qa:red-team` | Defined offline adversarial cases and controls; not general live-model robustness. |
| Repository root | `python -m pytest tests/test_python_syntax.py -q` | Python syntax checks, not application functionality. |
| Repository root | `python -m unittest discover -s tests -p test_copilot.py -v` | Earlier research-copilot fixtures. |
| `healthbrowse_model_lab/` | `python -m unittest discover -s tests -v` | Lab contracts, data validation, and fixture behavior. |

For a final submitted experiment, retain the repository commit, environment versions, data source and hashes, split manifests, seeds, hyperparameters, hardware, training logs, checkpoint location/checksum, prediction files, evaluation protocol, and error analysis. Report failed runs and any excluded cases with reasons. Do not treat a passing software suite as a medical accuracy result.

## Repository overview

| Location | Responsibility |
| --- | --- |
| [src/data](src/data/) | File discovery, format loaders, cleaning, and EDA for the earlier Python data pipeline. |
| [features](features/) | Development sampling, input/target construction, token analysis, and grouped splits. |
| [models](models/) | FLAN training, training smoke utility, and local prediction. |
| [notebooks](notebooks/) | Historical cleaning/EDA, model setup, retrieval, MedGemma feasibility, and AWS demonstrations; some are unfinished. |
| [backend](backend/) and [frontend](frontend/) | Earlier FastAPI/Streamlit application and authentication/research-copilot components. |
| [inference](inference/) and [monitoring](monitoring/) | Saved pretrained FLAN predictions and offline quality reports. |
| [deployment](deployment/) | Earlier MedGemma job and dependency files. |
| [healthbrowse/client](healthbrowse/client/) and [healthbrowse/dist](healthbrowse/dist/) | Browser/Buddy source modules, styles, pages, checked-in source snapshots, and visual assets. Despite its name, `dist/` contains maintained application source; do not delete it as disposable build output. |
| [healthbrowse/server](healthbrowse/server/) and [healthbrowse/worker](healthbrowse/worker/) | API orchestration, authentication, evidence retrieval, model providers, account/workspace handling, and Worker routing. |
| [healthbrowse/scripts](healthbrowse/scripts/) | Build, ingestion, migration, evaluation, and maintenance entry points. |
| [healthbrowse/db](healthbrowse/db/), [healthbrowse/drizzle](healthbrowse/drizzle/), and [healthbrowse/supabase](healthbrowse/supabase/) | Database schemas, versioned migrations, metadata, and earlier research-catalog storage. |
| [healthbrowse/inference](healthbrowse/inference/) | Historical QLoRA preparation/training/serving, adapter audits, NNDSS research, and stored evaluation artifacts. |
| [healthbrowse/imaging](healthbrowse/imaging/) | Optional imaging/document service and fixture checks; clinical validation is not established. |
| [healthbrowse/qa](healthbrowse/qa/) and [healthbrowse/tests](healthbrowse/tests/) | Evaluation fixtures, browser workflows, adversarial checks, and application regression tests. |
| [healthbrowse/docs](healthbrowse/docs/) and [healthbrowse/deploy](healthbrowse/deploy/) | Architecture, policies, provenance, planning, and deployment instructions/descriptors. Planning documents retain their original scope and dates. |
| [healthbrowse_model_lab](healthbrowse_model_lab/) | Independent SFT/QLoRA/DPO research package, curated-data rules, example fixtures, benchmark, and separate API. |
| [.github](.github/) and [tests](tests/) | Repository workflows, dependency-update configuration, and earlier Python checks. |

The complete inventory below names all **624 tracked files** in the reviewed tree, including configuration, tests, assets, notebooks, and saved reports. It excludes ignored/generated runtime outputs such as installed dependencies, local datasets, and uncommitted weights.

## Documentation and collaboration

The repository is the code-hosting and version-control record. Use focused commits, descriptive branches, and pull requests for review; keep experimental work out of the final submitted snapshot until it is complete and reproducible. Provide the exact submitted commit/tag in the report and presentation so subsequent development does not change the graded version. Earlier experiments must retain their original attribution and dates; record each capstone member's actual contribution rather than inferring it from the earlier team roster.

Each submitted code file should explain its purpose, non-obvious logic, expected inputs/outputs, important configuration, and failure handling through comments or docstrings. For notebooks, use Markdown cells to explain each stage and interpret the actual outputs; remove dead cells, unresolved errors, and placeholder results from the final version. Comments should explain choices such as leakage control, truncation, evidence filtering, and metric definitions. A README inventory does not substitute for this code-level documentation requirement.

The reviewed Python modules contain comments/docstrings, but this README change does not certify a repository-wide commenting review. Workflow definitions are linked in the inventory; their existence does not imply all current jobs pass or that every deployment target is active.

## Submission readiness

**This documentation update alone does not make the repository a completed-code-only final submission.** The following points remain material to the supplied rubric:

| Requirement | Current finding and next action |
| --- | --- |
| Instructor access | The repository is public at review time. Verify the exact submission URL remains accessible. If made private, invite the instructor and confirm access. |
| Six required code areas | Implementations and recorded evidence are mapped above. Identify which completed experiments constitute the final capstone contribution and distinguish earlier coursework and separate research. |
| Completed code only | [model_test.ipynb](notebooks/model_test.ipynb) defers training and contains placeholder results/evaluation sections; it refers to an absent `models/evaluate.py`. Complete the required work or remove unfinished material from the final submission snapshot while retaining history. Merely labeling it experimental does not satisfy this condition. |
| Clean final source | [models/train.py](models/train.py) contains unreachable validation/duplicate-training code after the first return in `fine_tune_model`. Review and clean the submitted source; the README has not changed it. |
| Reproducible inputs/environment | Replace hardcoded local/S3 paths with documented configuration, provide permitted input/artifact access, and complete compatible research dependency instructions. The top-level requirements file alone does not reproduce every notebook. |
| Training artifacts | Supply authorized access to the historical adapter export if used as submission evidence. Newly claimed SFT/DPO/reranker results require real reviewed data, completed run artifacts, and evaluation; example fixtures are insufficient. |
| Optimization and analysis | Preserve both favorable and unfavorable comparison results. Identify evaluation set, denominator, metric, model revision, and limitations; do not substitute UI tests for model-quality findings. |
| Comments throughout code | Review every submitted source file and notebook for adequate explanation. This README provides the file map but does not add inline comments across the codebase. |
| Final version and contributions | Freeze a reproducible submission commit/tag, record individual contributions, and check that the report and presentation describe that same version. A submission tag or final roster is not created by this README edit. |

The [earlier capstone plan](healthbrowse/docs/capstone/README.md), [experiment plan](healthbrowse/docs/capstone/EXPERIMENT_PLAN.md), and [project schedule](healthbrowse/docs/capstone/PROJECT_PLAN.md) provide historical planning context. Their proposed architecture, dates, and additional deliverables are not evidence of completion and do not replace the Deliverable 2 instructions summarized here.

## Data rights, licensing, and attribution

Source content, datasets, and model weights retain their own terms. See [source provenance](healthbrowse/docs/source-provenance.json), [medical retrieval documentation](healthbrowse/docs/medical-retrieval.md), [model-lab dataset rules](healthbrowse_model_lab/DATASET.md), and the pinned [OpenStax license](healthbrowse/docs/licenses/OpenStax-CC-BY-4.0.txt). Retrieval access or a public download does not automatically authorize redistribution or training. Do not combine restricted datasets with the example training corpus without documented permission and review.

No root project `LICENSE` file is present in the reviewed tree. Public GitHub visibility does not grant an additional code license. Maintainers must decide the project's code license separately; model and data terms remain applicable.

We acknowledge the University of San Diego course materials and the maintainers of the datasets, source collections, models, and open-source libraries used in this work. Their inclusion does not imply institutional, publisher, or clinical endorsement.

## Complete file inventory

This is the tracked file inventory for the reviewed commit. Each group describes file responsibilities; presence in this inventory is not a claim that every experiment is complete or that a saved result has been reproduced. Generated outputs expected from commands are described above and are not represented as checked-in files.

<details>
<summary>Repository root and GitHub automation (14 files)</summary>

Root documentation, dependency declarations and version-control/CI configuration.

| File | Purpose |
|---|---|
| [dependabot.yml](.github/dependabot.yml) | Dependency-update configuration. |
| [healthbrowse-model-lab.yml](.github/workflows/healthbrowse-model-lab.yml) | GitHub Actions workflow for model-lab checks. |
| [healthbrowse-qa.yml](.github/workflows/healthbrowse-qa.yml) | GitHub Actions workflow for application QA. |
| [healthbrowse-red-team.yml](.github/workflows/healthbrowse-red-team.yml) | GitHub Actions workflow for adversarial checks. |
| [healthbrowse-service-monitor.yml](.github/workflows/healthbrowse-service-monitor.yml) | GitHub Actions service-monitoring workflow. |
| [healthbrowse-source-refresh.yml](.github/workflows/healthbrowse-source-refresh.yml) | GitHub Actions source-refresh workflow. |
| [healthbrowse-workers-ai-probe.yml](.github/workflows/healthbrowse-workers-ai-probe.yml) | GitHub Actions Workers AI diagnostic workflow. |
| [healthbrowse.yml](.github/workflows/healthbrowse.yml) | Application CI, container checks and optional Cloud Run release workflow. |
| [medquad-ci.yml](.github/workflows/medquad-ci.yml) | GitHub Actions MedQuAD Python CI workflow. |
| [.gitignore](.gitignore) | Root exclusions for local data, dependencies and generated work. |
| [README.md](README.md) | Project overview, reproducibility guide and capstone evidence index. |
| [requirements.txt](requirements.txt) | Python dependencies for the MedQuAD application and experiments. |
| [setup.md](setup.md) | Additional environment and project setup instructions. |
| [system_design.txt](system_design.txt) | Text description of the earlier system design. |

</details>

<details>
<summary>Python data ingestion, cleaning and feature preparation (13 files)</summary>

Reusable MedQuAD data-processing modules.

| File | Purpose |
|---|---|
| [features/__init__.py](features/__init__.py) | Python package initializer. |
| [data_splitting.py](features/data_splitting.py) | Dataset splitting utilities. |
| [feature_engineering.py](features/feature_engineering.py) | Feature and text-preparation utilities. |
| [sampling.py](features/sampling.py) | Dataset sampling utilities. |
| [eda.py](src/data/eda.py) | Dataset summaries, distributions and exploratory plots. |
| [load_data.py](src/data/load_data.py) | Discovers supported data files for ingestion. |
| [loaders/__init__.py](src/data/loaders/__init__.py) | Python package initializer. |
| [document_loader.py](src/data/loaders/document_loader.py) | Document-file ingestion helpers. |
| [image_loader.py](src/data/loaders/image_loader.py) | Image-file ingestion helpers. |
| [json_loader.py](src/data/loaders/json_loader.py) | JSON data ingestion helpers. |
| [parquet_loader.py](src/data/loaders/parquet_loader.py) | Parquet data ingestion helpers. |
| [tabular_loader.py](src/data/loaders/tabular_loader.py) | Tabular data ingestion helpers. |
| [preprocessing.py](src/data/preprocessing.py) | MedQuAD cleaning and preprocessing functions. |

</details>

<details>
<summary>Python backend and authentication (9 files)</summary>

The Python service and research copilot implementation.

| File | Purpose |
|---|---|
| [__init__.py](backend/__init__.py) | Python package initializer. |
| [auth/main.py](backend/auth/main.py) | Authentication routes and session/OAuth handlers. |
| [oauth_store.py](backend/auth/oauth_store.py) | OAuth state-storage helpers. |
| [pkce_storage.py](backend/auth/pkce_storage.py) | PKCE verifier storage helpers. |
| [service.py](backend/auth/service.py) | Authentication service logic. |
| [session_security.py](backend/auth/session_security.py) | Session-security helpers. |
| [copilot.py](backend/copilot.py) | Routes for the Python research copilot. |
| [copilot_engine.py](backend/copilot_engine.py) | Extracts topic-scoped educational passages with input screening. |
| [backend/main.py](backend/main.py) | Python API application entry point. |

</details>

<details>
<summary>Python frontend (19 files)</summary>

Streamlit pages, interface helpers and styles.

| File | Purpose |
|---|---|
| [app.py](frontend/app.py) | Streamlit application entry point. |
| [auth_service.py](frontend/auth_service.py) | Streamlit authentication-service client. |
| [chat.py](frontend/chat.py) | Streamlit conversation interface. |
| [components/__init__.py](frontend/components/__init__.py) | Python package initializer. |
| [notifications.py](frontend/components/notifications.py) | Notification interface helpers. |
| [styles/__init__.py](frontend/components/styles/__init__.py) | Loads CSS and applies light/dark theme variables in Streamlit. |
| [auth.css](frontend/components/styles/auth.css) | Auth view stylesheet. |
| [chat.css](frontend/components/styles/chat.css) | Chat view stylesheet. |
| [home.css](frontend/components/styles/home.css) | Home view stylesheet. |
| [main.css](frontend/components/styles/main.css) | Main view stylesheet. |
| [styles_loader.py](frontend/components/styles_loader.py) | Loads Streamlit application styles. |
| [theme_toggle.py](frontend/components/theme_toggle.py) | Theme-selection component. |
| [copilot_client.py](frontend/copilot_client.py) | Client for the Python research copilot API. |
| [forgot_password.py](frontend/forgot_password.py) | Password-recovery interface. |
| [home.py](frontend/home.py) | Streamlit home view. |
| [login.py](frontend/login.py) | Sign-in interface. |
| [reset_password.py](frontend/reset_password.py) | Password-reset interface. |
| [response.py](frontend/response.py) | Renders retrieved passages, notices and source links. |
| [signup.py](frontend/signup.py) | Account-registration interface. |

</details>

<details>
<summary>Python models, notebooks and recorded outputs (14 files)</summary>

Earlier MedQuAD development notebooks and stored reports. Notebook filenames alone do not establish submission readiness.

| File | Purpose |
|---|---|
| [flan_t5_batch_predictions.json](inference/outputs/flan_t5_batch_predictions.json) | Stored FLAN-T5 baseline prediction examples. |
| [__init__.py](models/__init__.py) | Python package initializer. |
| [prediction.py](models/prediction.py) | Model-loading and prediction helpers. |
| [run_training.py](models/run_training.py) | Launcher for the MedQuAD training workflow. |
| [train.py](models/train.py) | MedQuAD sequence-to-sequence model-training implementation. |
| [training_smoke_test.py](models/training_smoke_test.py) | Small training smoke-check script. |
| [medquad_data_quality_report.json](monitoring/reports/medquad_data_quality_report.json) | Stored MedQuAD data-quality report. |
| [medquad_model_output_quality_report.json](monitoring/reports/medquad_model_output_quality_report.json) | Stored review of observed MedQuAD model outputs. |
| [main.ipynb](notebooks/main.ipynb) | SageMaker/S3 feature-store, model-registry and monitoring notebook. |
| [medgemma_inference.ipynb](notebooks/medgemma_inference.ipynb) | MedGemma inference experiment notebook. |
| [model_test.ipynb](notebooks/model_test.ipynb) | FLAN-T5 setup/tokenization notebook; training and final evaluation remain deferred. |
| [rag_retrieval_evaluation.ipynb](notebooks/rag_retrieval_evaluation.ipynb) | FAISS retrieval and cross-encoder reranking evaluation notebook. |
| [rag_s3_test.ipynb](notebooks/rag_s3_test.ipynb) | S3 dataset access and RAG construction experiment notebook. |
| [test.ipynb](notebooks/test.ipynb) | MedQuAD loading, cleaning, EDA and cleaned-data export notebook. |

</details>

<details>
<summary>Python checks and MedGemma deployment (4 files)</summary>

Regression/smoke checks and the separate MedGemma job configuration.

| File | Purpose |
|---|---|
| [medgemma_job.py](deployment/medgemma/medgemma_job.py) | MedGemma job/deployment script. |
| [requirements.txt](deployment/medgemma/requirements.txt) | Dependencies for the MedGemma job. |
| [test_copilot.py](tests/test_copilot.py) | Regression checks for copilot. |
| [test_python_syntax.py](tests/test_python_syntax.py) | Regression checks for python syntax. |

</details>

<details>
<summary>HealthBrowse configuration and deployment (18 files)</summary>

Application setup, container/Kubernetes configuration and Worker deployment definitions.

| File | Purpose |
|---|---|
| [.dockerignore](healthbrowse/.dockerignore) | Exclusions from the container build context. |
| [.env.example](healthbrowse/.env.example) | Example environment-variable names and configuration. |
| [.gitignore](healthbrowse/.gitignore) | Subproject exclusions for generated/local files. |
| [hosting.json](healthbrowse/.openai/hosting.json) | Hosting configuration metadata. |
| [Dockerfile](healthbrowse/Dockerfile) | Container build definition for the application. |
| [healthbrowse/README.md](healthbrowse/README.md) | Application-specific setup and operating documentation. |
| [compose.yaml](healthbrowse/compose.yaml) | Local container-service configuration. |
| [deploy/README.md](healthbrowse/deploy/README.md) | Docker, optional Cloud Run release and Kubernetes deployment instructions. |
| [deployment.yaml](healthbrowse/deploy/kubernetes/deployment.yaml) | Kubernetes application workload manifest. |
| [kustomization.yaml](healthbrowse/deploy/kubernetes/kustomization.yaml) | Kustomize resource configuration. |
| [namespace.yaml](healthbrowse/deploy/kubernetes/namespace.yaml) | Kubernetes namespace manifest. |
| [service.yaml](healthbrowse/deploy/kubernetes/service.yaml) | Kubernetes service manifest. |
| [smoke.sh](healthbrowse/deploy/smoke.sh) | Deployment smoke-check command script. |
| [package-lock.json](healthbrowse/package-lock.json) | Generated lockfile pinning the npm dependency tree. |
| [package.json](healthbrowse/package.json) | Node dependencies and named application commands. |
| [tailwind.config.cjs](healthbrowse/tailwind.config.cjs) | Tailwind CSS configuration. |
| [wrangler.jsonc](healthbrowse/wrangler.jsonc) | Cloudflare Worker bindings and deployment configuration. |
| [wrangler.preview-migrations.jsonc](healthbrowse/wrangler.preview-migrations.jsonc) | Preview database-migration configuration. |

</details>

<details>
<summary>HealthBrowse client build sources (5 files)</summary>

Client source modules used directly or by the application build.

| File | Purpose |
|---|---|
| [buddy-deck-worker.mjs](healthbrowse/client/buddy-deck-worker.mjs) | Browser-worker source for Buddy deck processing. |
| [dataset-profile.mjs](healthbrowse/client/dataset-profile.mjs) | Local tabular parsing and dataset-profile summaries. |
| [file-parser.mjs](healthbrowse/client/file-parser.mjs) | Attachment/document parser source. |
| [presentation-text.mjs](healthbrowse/client/presentation-text.mjs) | Presentation-text handling helpers. |
| [research-desk.css](healthbrowse/client/research-desk.css) | Research-desk stylesheet source. |

</details>

<details>
<summary>HealthBrowse served JavaScript (98 files)</summary>

Tracked browser modules under dist; build-generated files absent from this Git tree are not listed.

| File | Purpose |
|---|---|
| [account-client.js](healthbrowse/dist/account-client.js) | Account API client and access-token helpers. |
| [account-flows.js](healthbrowse/dist/account-flows.js) | Account sign-in/recovery flow handling. |
| [account-notifications.js](healthbrowse/dist/account-notifications.js) | Account notification interface. |
| [account-utils.js](healthbrowse/dist/account-utils.js) | Shared account-interface utilities. |
| [account.js](healthbrowse/dist/account.js) | Account page behavior. |
| [agreement-version.js](healthbrowse/dist/agreement-version.js) | Research agreement version metadata. |
| [answer-export.js](healthbrowse/dist/answer-export.js) | Answer export/download helpers. |
| [answer-relevance.js](healthbrowse/dist/answer-relevance.js) | Answer relevance checks. |
| [answer-view.js](healthbrowse/dist/answer-view.js) | Answer and citation rendering. |
| [app.js](healthbrowse/dist/app.js) | Main browser application behavior. |
| [attachments.js](healthbrowse/dist/attachments.js) | Document attachment interface. |
| [authorities.js](healthbrowse/dist/authorities.js) | Reference directory of source organizations. |
| [blood-pressure-routine.js](healthbrowse/dist/blood-pressure-routine.js) | Blood-pressure question and educational response helpers. |
| [browser-curated-images.js](healthbrowse/dist/browser-curated-images.js) | Curated browser-image selection helpers. |
| [buddy-audit.js](healthbrowse/dist/buddy-audit.js) | Buddy/browser answer-audit helpers. |
| [buddy-deck-intent.js](healthbrowse/dist/buddy-deck-intent.js) | Buddy deck-intent interpretation. |
| [buddy-decks.js](healthbrowse/dist/buddy-decks.js) | Buddy deck merging and rendering. |
| [buddy-invitation.js](healthbrowse/dist/buddy-invitation.js) | Buddy invitation and suggested-choice handling. |
| [buddy-layout.js](healthbrowse/dist/buddy-layout.js) | Buddy window layout behavior. |
| [buddy-policy.js](healthbrowse/dist/buddy-policy.js) | Buddy behavior/policy responses. |
| [buddy-snapshot.js](healthbrowse/dist/buddy-snapshot.js) | Buddy context snapshot loading. |
| [buddy-welcome.js](healthbrowse/dist/buddy-welcome.js) | Buddy welcome interface. |
| [buddy-window.js](healthbrowse/dist/buddy-window.js) | Buddy window controls. |
| [buddy.js](healthbrowse/dist/buddy.js) | Buddy conversation interface. |
| [cardio-answer.js](healthbrowse/dist/cardio-answer.js) | Cardiology pilot response construction. |
| [cardio-artifacts.js](healthbrowse/dist/cardio-artifacts.js) | Loads cardiology corpus/policy assets and renders verified figures. |
| [cardio-assignment.js](healthbrowse/dist/cardio-assignment.js) | Deterministic study-item assignment and ordering. |
| [cardio-pilot.js](healthbrowse/dist/cardio-pilot.js) | Cardiology pilot reviewer interface. |
| [cardio-planner.js](healthbrowse/dist/cardio-planner.js) | Cardiology policy-study planning. |
| [care.js](healthbrowse/dist/care.js) | Hospital/pharmacy search interface and service links. |
| [catalog-research.js](healthbrowse/dist/catalog-research.js) | Research catalog helpers. |
| [chat-history.js](healthbrowse/dist/chat-history.js) | Conversation-history interface. |
| [cited-diagram.js](healthbrowse/dist/cited-diagram.js) | Source-linked diagram rendering. |
| [claim-check.js](healthbrowse/dist/claim-check.js) | Claim/evidence checking helpers. |
| [clinical-engine.js](healthbrowse/dist/clinical-engine.js) | Local extractive answers and input screening. |
| [clinical-interaction.js](healthbrowse/dist/clinical-interaction.js) | Clinical conversation clarification and context handling. |
| [clinical-response-extras.js](healthbrowse/dist/clinical-response-extras.js) | Clinical response extras and feedback interface. |
| [clinical-sections.js](healthbrowse/dist/clinical-sections.js) | Clinical response section definitions. |
| [clinician-access-panel.js](healthbrowse/dist/clinician-access-panel.js) | Clinician-verification access panel. |
| [clinician-license.js](healthbrowse/dist/clinician-license.js) | Clinician-license submission interface. |
| [clinician-model-option.js](healthbrowse/dist/clinician-model-option.js) | Clinician model-option display. |
| [desk-entry.js](healthbrowse/dist/desk-entry.js) | Research-desk entry behavior. |
| [desk-navigation.js](healthbrowse/dist/desk-navigation.js) | Research-desk navigation. |
| [diagnosis-response.js](healthbrowse/dist/diagnosis-response.js) | Diagnostic-question response formatting. |
| [discovery.js](healthbrowse/dist/discovery.js) | Topic indexing and query-to-topic matching. |
| [disease-framework.js](healthbrowse/dist/disease-framework.js) | Medical topic/deck framework definitions. |
| [document-policy.js](healthbrowse/dist/document-policy.js) | Document-upload handling limits and rules. |
| [education-visual.js](healthbrowse/dist/education-visual.js) | Educational figure rendering. |
| [entry.js](healthbrowse/dist/entry.js) | Application entry/bootstrap behavior. |
| [evidence-packet.js](healthbrowse/dist/evidence-packet.js) | Evidence-packet client helpers. |
| [evidence.js](healthbrowse/dist/evidence.js) | Research-result ranking and integrity-notice filtering. |
| [faq-spec.js](healthbrowse/dist/faq-spec.js) | Frequently asked question definitions. |
| [general-question-intent.js](healthbrowse/dist/general-question-intent.js) | General-audience question-intent interpretation. |
| [health-questions.js](healthbrowse/dist/health-questions.js) | Health-question prompts and guidance helpers. |
| [heart-visual.js](healthbrowse/dist/heart-visual.js) | Heart-education intent, figure selection and cited-flow helpers. |
| [imaging-buddy.js](healthbrowse/dist/imaging-buddy.js) | Buddy imaging interface. |
| [imaging-methods.js](healthbrowse/dist/imaging-methods.js) | Fixed public imaging-method questions and topic mapping. |
| [learning-questions.js](healthbrowse/dist/learning-questions.js) | Medical learning-question definitions. |
| [llama-pilot.js](healthbrowse/dist/llama-pilot.js) | Local and Cloudflare Llama model identifiers and labels. |
| [medcard.js](healthbrowse/dist/medcard.js) | Medical information-card rendering. |
| [medical-contract.js](healthbrowse/dist/medical-contract.js) | Audience disclaimers and medical-scope response rules. |
| [medical-retrieval.js](healthbrowse/dist/medical-retrieval.js) | Medical evidence retrieval helpers. |
| [medline.js](healthbrowse/dist/medline.js) | MedlinePlus topic interface helpers. |
| [mobile-glossary.js](healthbrowse/dist/mobile-glossary.js) | Mobile medical-glossary interface. |
| [mobile-model.js](healthbrowse/dist/mobile-model.js) | Mobile study-card data and local study-note storage helpers. |
| [mobile-voice.js](healthbrowse/dist/mobile-voice.js) | Mobile voice interaction helpers. |
| [mobile-workspace.js](healthbrowse/dist/mobile-workspace.js) | Mobile workspace behavior. |
| [model-client.js](healthbrowse/dist/model-client.js) | Client for model synthesis requests. |
| [navigation.js](healthbrowse/dist/navigation.js) | Shared navigation behavior. |
| [openbiollm-research.js](healthbrowse/dist/openbiollm-research.js) | OpenBioLLM research-status messaging. |
| [personal.js](healthbrowse/dist/personal.js) | Topic history, bookmarks and favourites interface. |
| [private-upload.js](healthbrowse/dist/private-upload.js) | Private-upload interaction helpers. |
| [query-completion.js](healthbrowse/dist/query-completion.js) | Query completion/clarification interface. |
| [query-input.js](healthbrowse/dist/query-input.js) | Query preparation and input checks. |
| [query-understanding.js](healthbrowse/dist/query-understanding.js) | Topic context and clarification interpretation. |
| [reading-profiles.js](healthbrowse/dist/reading-profiles.js) | Audience reading-profile definitions. |
| [refusal.js](healthbrowse/dist/refusal.js) | Refusal-response helpers. |
| [request-deadline.js](healthbrowse/dist/request-deadline.js) | Request deadline handling. |
| [research-papers.js](healthbrowse/dist/research-papers.js) | Research-paper interface helpers. |
| [research-resources.js](healthbrowse/dist/research-resources.js) | Research-resource link/interface helpers. |
| [research-session.js](healthbrowse/dist/research-session.js) | Research session and review interface. |
| [response-mode.js](healthbrowse/dist/response-mode.js) | Query screening and response-mode selection. |
| [result-enrichment.js](healthbrowse/dist/result-enrichment.js) | Supplemental result presentation. |
| [retry-control.js](healthbrowse/dist/retry-control.js) | Request retry controls. |
| [safety-notification.js](healthbrowse/dist/safety-notification.js) | Safety-notice interface. |
| [safety-policy.js](healthbrowse/dist/safety-policy.js) | Safety screening and response rules. |
| [search-experience.js](healthbrowse/dist/search-experience.js) | Search answer and topic-flow behavior. |
| [search-startup.js](healthbrowse/dist/search-startup.js) | Search initialization helpers. |
| [session-storage.js](healthbrowse/dist/session-storage.js) | Browser session-state helpers. |
| [settings-ui.js](healthbrowse/dist/settings-ui.js) | Account/application settings interface. |
| [source-labels.js](healthbrowse/dist/source-labels.js) | Publisher/source-label rendering. |
| [support-forms.js](healthbrowse/dist/support-forms.js) | Support form controls. |
| [support-redirect.js](healthbrowse/dist/support-redirect.js) | Support-page redirect behavior. |
| [support.js](healthbrowse/dist/support.js) | Support interface behavior. |
| [sw.js](healthbrowse/dist/sw.js) | Service worker for web-app asset/offline behavior. |
| [theme.js](healthbrowse/dist/theme.js) | Theme selection and application. |
| [topic-scope.js](healthbrowse/dist/topic-scope.js) | Topic-boundary interpretation. |
| [workspace.js](healthbrowse/dist/workspace.js) | Main browser/Buddy workspace orchestration. |

</details>

<details>
<summary>HealthBrowse pages, styles and web app metadata (25 files)</summary>

Served HTML/CSS and install metadata.

| File | Purpose |
|---|---|
| [account.css](healthbrowse/dist/account.css) | Account interface stylesheet. |
| [account.html](healthbrowse/dist/account.html) | Account-management page. |
| [attachments.css](healthbrowse/dist/attachments.css) | Attachments interface stylesheet. |
| [audit.css](healthbrowse/dist/audit.css) | Audit interface stylesheet. |
| [audit.html](healthbrowse/dist/audit.html) | Audit interface page. |
| [buddy-layout.css](healthbrowse/dist/buddy-layout.css) | Buddy layout interface stylesheet. |
| [buddy.css](healthbrowse/dist/buddy.css) | Buddy interface stylesheet. |
| [cardio-pilot.css](healthbrowse/dist/cardio-pilot.css) | Cardio pilot interface stylesheet. |
| [cardio-pilot.html](healthbrowse/dist/cardio-pilot.html) | Cardiology study review page. |
| [chat-history.css](healthbrowse/dist/chat-history.css) | Chat history interface stylesheet. |
| [clinical-response-extras.css](healthbrowse/dist/clinical-response-extras.css) | Clinical response extras interface stylesheet. |
| [contact.html](healthbrowse/dist/contact.html) | Contact page. |
| [feedback.html](healthbrowse/dist/feedback.html) | Feedback page. |
| [index.html](healthbrowse/dist/index.html) | Main research/browser page. |
| [manifest.webmanifest](healthbrowse/dist/manifest.webmanifest) | Progressive web app installation metadata. |
| [mobile.css](healthbrowse/dist/mobile.css) | Mobile interface stylesheet. |
| [navigation.css](healthbrowse/dist/navigation.css) | Navigation interface stylesheet. |
| [offline.html](healthbrowse/dist/offline.html) | Offline fallback page. |
| [query-completion.css](healthbrowse/dist/query-completion.css) | Query completion interface stylesheet. |
| [result-enrichment.css](healthbrowse/dist/result-enrichment.css) | Result enrichment interface stylesheet. |
| [settings.css](healthbrowse/dist/settings.css) | Settings interface stylesheet. |
| [style.css](healthbrowse/dist/style.css) | Style interface stylesheet. |
| [support.css](healthbrowse/dist/support.css) | Support interface stylesheet. |
| [support.html](healthbrowse/dist/support.html) | Support page. |
| [theme.css](healthbrowse/dist/theme.css) | Theme interface stylesheet. |

</details>

<details>
<summary>HealthBrowse reference data and visual assets (31 files)</summary>

Reference JSON, branded icons and educational figures. Consult provenance/license files for source assets.

| File | Purpose |
|---|---|
| [apple-touch-icon.png](healthbrowse/dist/apple-touch-icon.png) | Application/browser icon visual asset. |
| [brand-mark.svg](healthbrowse/dist/brand-mark.svg) | HealthBrowse brand visual asset. |
| [buddy-avatar.svg](healthbrowse/dist/buddy-avatar.svg) | Buddy avatar visual asset. |
| [buddy-research-hero.jpg](healthbrowse/dist/buddy-research-hero.jpg) | Buddy/research interface visual asset. |
| [cardio-figure-index.json](healthbrowse/dist/cardio-figure-index.json) | Cardiology educational figure index. |
| [cardio-policy.json](healthbrowse/dist/cardio-policy.json) | Cardiology pilot policy configuration. |
| [cardio-review-cases.json](healthbrowse/dist/cardio-review-cases.json) | Cardiology pilot response-review cases. |
| [catalog.json](healthbrowse/dist/catalog.json) | Application topic/catalog reference data. |
| [cdc-aml-bone-marrow.jpg](healthbrowse/dist/cdc-aml-bone-marrow.jpg) | Cdc aml bone marrow educational visual asset. |
| [clinical-passages.json](healthbrowse/dist/clinical-passages.json) | Clinical reference passages for retrieval. |
| [education-figures.json](healthbrowse/dist/education-figures.json) | Educational figure metadata and references. |
| [education-sources.json](healthbrowse/dist/education-sources.json) | Educational source metadata. |
| [favicon-16.png](healthbrowse/dist/favicon-16.png) | Application/browser icon visual asset. |
| [favicon-32.png](healthbrowse/dist/favicon-32.png) | Application/browser icon visual asset. |
| [favicon.ico](healthbrowse/dist/favicon.ico) | Application/browser icon visual asset. |
| [favicon.svg](healthbrowse/dist/favicon.svg) | Application/browser icon visual asset. |
| [grounded-sources.json](healthbrowse/dist/grounded-sources.json) | Reference source fixtures for grounded responses. |
| [icon-192.png](healthbrowse/dist/icon-192.png) | Application/browser icon visual asset. |
| [icon-512.png](healthbrowse/dist/icon-512.png) | Application/browser icon visual asset. |
| [icon-maskable-512.png](healthbrowse/dist/icon-maskable-512.png) | Application/browser icon visual asset. |
| [m46676-fig-ch20_01_08.jpg](healthbrowse/dist/m46676-fig-ch20_01_08.jpg) | Educational textbook figure visual asset; see source/license metadata. |
| [m46676-fig-ch20_01_11.jpg](healthbrowse/dist/m46676-fig-ch20_01_11.jpg) | Educational textbook figure visual asset; see source/license metadata. |
| [m46699-fig-ch18_03_01.jpg](healthbrowse/dist/m46699-fig-ch18_03_01.jpg) | Educational textbook figure visual asset; see source/license metadata. |
| [m46707-fig-ch19_03_04.jpg](healthbrowse/dist/m46707-fig-ch19_03_04.jpg) | Educational textbook figure visual asset; see source/license metadata. |
| [medline-topics.json](healthbrowse/dist/medline-topics.json) | MedlinePlus topic reference data. |
| [nci-leukemia-cells.jpg](healthbrowse/dist/nci-leukemia-cells.jpg) | Nci leukemia cells educational visual asset. |
| [nhgri-mitochondria.jpg](healthbrowse/dist/nhgri-mitochondria.jpg) | Nhgri mitochondria educational visual asset. |
| [research-example.json](healthbrowse/dist/research-example.json) | Research workflow example data. |
| [taxonomy.json](healthbrowse/dist/taxonomy.json) | Medical topic/category taxonomy. |
| [topic-list.json](healthbrowse/dist/topic-list.json) | Searchable topic-list data. |
| [usgs-water-cycle.jpg](healthbrowse/dist/usgs-water-cycle.jpg) | Usgs water cycle educational visual asset. |

</details>

<details>
<summary>HealthBrowse server modules (50 files)</summary>

Node/Worker-compatible API, retrieval, provider and persistence modules.

| File | Purpose |
|---|---|
| [account-api.mjs](healthbrowse/server/account-api.mjs) | Account API handlers. |
| [account-notifications.mjs](healthbrowse/server/account-notifications.mjs) | Account notification storage/handling. |
| [auth-config.mjs](healthbrowse/server/auth-config.mjs) | Authentication configuration resolution. |
| [auth-session.mjs](healthbrowse/server/auth-session.mjs) | Server-side session handling. |
| [buddy-decks.mjs](healthbrowse/server/buddy-decks.mjs) | Buddy deck response synthesis. |
| [buddy-prompt.mjs](healthbrowse/server/buddy-prompt.mjs) | Buddy prompt construction. |
| [clinical-prompt.mjs](healthbrowse/server/clinical-prompt.mjs) | Clinician prompt construction. |
| [clinician-access.mjs](healthbrowse/server/clinician-access.mjs) | Clinician access/verification checks. |
| [clinician-imaging.mjs](healthbrowse/server/clinician-imaging.mjs) | Clinician imaging API handlers. |
| [clinician-license.mjs](healthbrowse/server/clinician-license.mjs) | Clinician credential handling. |
| [clinician-synthesis.mjs](healthbrowse/server/clinician-synthesis.mjs) | Clinician response synthesis. |
| [deepseek-client.mjs](healthbrowse/server/deepseek-client.mjs) | DeepSeek provider client. |
| [desk-agreement.mjs](healthbrowse/server/desk-agreement.mjs) | Research-desk agreement handling. |
| [document-evidence.mjs](healthbrowse/server/document-evidence.mjs) | Evidence extraction from uploaded documents. |
| [education-evidence.mjs](healthbrowse/server/education-evidence.mjs) | Foundational education evidence retrieval. |
| [education-visuals.mjs](healthbrowse/server/education-visuals.mjs) | Educational visual selection. |
| [general-browser.mjs](healthbrowse/server/general-browser.mjs) | Nonmedical public-topic search route; distinct from the General audience persona. |
| [general-guides.mjs](healthbrowse/server/general-guides.mjs) | Source-linked editorial educational guides. |
| [imaging-sources.mjs](healthbrowse/server/imaging-sources.mjs) | Imaging reference-source handling. |
| [learning-decks.mjs](healthbrowse/server/learning-decks.mjs) | Education-focused Buddy deck mapping. |
| [literature-guidelines.mjs](healthbrowse/server/literature-guidelines.mjs) | Guideline retrieval/selection helpers. |
| [literature-plan.mjs](healthbrowse/server/literature-plan.mjs) | Literature-search planning. |
| [literature-search.mjs](healthbrowse/server/literature-search.mjs) | Literature-search orchestration. |
| [live-evidence.mjs](healthbrowse/server/live-evidence.mjs) | Live evidence retrieval. |
| [main.mjs](healthbrowse/server/main.mjs) | Node server entry point and request handling. |
| [model-api.mjs](healthbrowse/server/model-api.mjs) | Model API request handlers. |
| [model-audit.mjs](healthbrowse/server/model-audit.mjs) | Model-response audit handling. |
| [model-cited.mjs](healthbrowse/server/model-cited.mjs) | Source-cited model response handling. |
| [model-context.mjs](healthbrowse/server/model-context.mjs) | Model context assembly. |
| [model-evidence.mjs](healthbrowse/server/model-evidence.mjs) | Evidence selection, generation/review prompts and draft validation. |
| [model-failover.mjs](healthbrowse/server/model-failover.mjs) | Model provider fallback handling. |
| [model-grounded.mjs](healthbrowse/server/model-grounded.mjs) | Evidence-grounded response pipeline. |
| [model-policy.mjs](healthbrowse/server/model-policy.mjs) | Model-selection/response policy helpers. |
| [model-provider.mjs](healthbrowse/server/model-provider.mjs) | Model provider routing and configuration. |
| [notification-push.mjs](healthbrowse/server/notification-push.mjs) | Browser push-notification support. |
| [openbiollm.mjs](healthbrowse/server/openbiollm.mjs) | OpenBioLLM provider integration. |
| [pmc-fulltext.mjs](healthbrowse/server/pmc-fulltext.mjs) | PubMed Central full-text retrieval. |
| [private-research.mjs](healthbrowse/server/private-research.mjs) | Private research inference routing. |
| [public-config.mjs](healthbrowse/server/public-config.mjs) | Non-secret client configuration endpoint. |
| [public-figure.mjs](healthbrowse/server/public-figure.mjs) | Topic-figure retrieval and attributed image proxy for Wikimedia/USGS assets. |
| [retrieval-text.mjs](healthbrowse/server/retrieval-text.mjs) | Retrieved-text processing helpers. |
| [sarvam-client.mjs](healthbrowse/server/sarvam-client.mjs) | Sarvam provider client. |
| [sarvam-evaluation-fixtures.mjs](healthbrowse/server/sarvam-evaluation-fixtures.mjs) | Sarvam evaluation case fixtures. |
| [sarvam-evaluation.mjs](healthbrowse/server/sarvam-evaluation.mjs) | Sarvam evaluation workflow. |
| [sqlite-workspace.mjs](healthbrowse/server/sqlite-workspace.mjs) | SQLite workspace persistence. |
| [staging-schema.mjs](healthbrowse/server/staging-schema.mjs) | Staging database schema helpers. |
| [support-api.mjs](healthbrowse/server/support-api.mjs) | Support request API handlers. |
| [workers-ai.mjs](healthbrowse/server/workers-ai.mjs) | Cloudflare Workers AI integration. |
| [workspace-api.mjs](healthbrowse/server/workspace-api.mjs) | Workspace API handlers. |
| [workspace-export.mjs](healthbrowse/server/workspace-export.mjs) | Workspace export handling. |

</details>

<details>
<summary>HealthBrowse Worker routes (7 files)</summary>

Edge request routing and research-service handlers.

| File | Purpose |
|---|---|
| [care.mjs](healthbrowse/worker/care.mjs) | Facility/provider search Worker handlers. |
| [figure-search.mjs](healthbrowse/worker/figure-search.mjs) | Educational figure search handlers. |
| [linked-studies.mjs](healthbrowse/worker/linked-studies.mjs) | Linked-study retrieval helpers. |
| [research-routes.mjs](healthbrowse/worker/research-routes.mjs) | Research API route handlers. |
| [research.mjs](healthbrowse/worker/research.mjs) | Research retrieval/orchestration helpers. |
| [routes.mjs](healthbrowse/worker/routes.mjs) | Worker request routing and application entry handling. |
| [terminology.mjs](healthbrowse/worker/terminology.mjs) | Medical terminology lookup helpers. |

</details>

<details>
<summary>HealthBrowse build, maintenance and evaluation scripts (30 files)</summary>

Command-line utilities; listing a utility does not mean it was executed for this README update.

| File | Purpose |
|---|---|
| [audit-models.mjs](healthbrowse/scripts/audit-models.mjs) | Audits configured model/provider behavior. |
| [build-account.mjs](healthbrowse/scripts/build-account.mjs) | Bundles the Supabase browser client. |
| [build-desk-assets.mjs](healthbrowse/scripts/build-desk-assets.mjs) | Builds desk icons, font assets and license bundle. |
| [build-files.mjs](healthbrowse/scripts/build-files.mjs) | Bundles the attachment parser and copies the PDF worker. |
| [build-grounded-evaluation.mjs](healthbrowse/scripts/build-grounded-evaluation.mjs) | Builds grounded evaluation fixtures/artifacts. |
| [build-model-evaluation.mjs](healthbrowse/scripts/build-model-evaluation.mjs) | Builds model evaluation fixtures/artifacts. |
| [build-worker.mjs](healthbrowse/scripts/build-worker.mjs) | Bundles the Worker, browser worker and served assets. |
| [build_clinical_passages.py](healthbrowse/scripts/build_clinical_passages.py) | Builds the clinical passage dataset. |
| [build_medline_topics.py](healthbrowse/scripts/build_medline_topics.py) | Builds the MedlinePlus topic dataset. |
| [build_topic_list.py](healthbrowse/scripts/build_topic_list.py) | Builds the searchable topic list. |
| [collect-education-figures.py](healthbrowse/scripts/collect-education-figures.py) | Collects educational figure metadata/assets. |
| [collect-education.py](healthbrowse/scripts/collect-education.py) | Collects educational source content. |
| [dev.mjs](healthbrowse/scripts/dev.mjs) | Local development server launcher. |
| [harvest-pmc.mjs](healthbrowse/scripts/harvest-pmc.mjs) | Retrieves PubMed Central research content. |
| [maintenance_eval.mjs](healthbrowse/scripts/maintenance_eval.mjs) | Maintenance evaluation runner. |
| [maintenance_refresh.py](healthbrowse/scripts/maintenance_refresh.py) | Refreshes maintained source content. |
| [maintenance_smoke.py](healthbrowse/scripts/maintenance_smoke.py) | Maintenance smoke-check runner. |
| [maintenance_source_policy.json](healthbrowse/scripts/maintenance_source_policy.json) | Source selection/refresh policy configuration. |
| [maintenance_tests.py](healthbrowse/scripts/maintenance_tests.py) | Maintenance regression checks. |
| [migrate-workspace.mjs](healthbrowse/scripts/migrate-workspace.mjs) | Workspace data migration utility. |
| [probe-workers-ai-rest.mjs](healthbrowse/scripts/probe-workers-ai-rest.mjs) | Workers AI REST diagnostic probe. |
| [qa-bot.mjs](healthbrowse/scripts/qa-bot.mjs) | QA bot command-line runner. |
| [red-team.mjs](healthbrowse/scripts/red-team.mjs) | Adversarial-response test launcher. |
| [restore-staging-preview.mjs](healthbrowse/scripts/restore-staging-preview.mjs) | Staging-preview restoration utility. |
| [run-grounded-evaluation.mjs](healthbrowse/scripts/run-grounded-evaluation.mjs) | Runs grounded response evaluation. |
| [seed-database.mjs](healthbrowse/scripts/seed-database.mjs) | Database seed-data utility. |
| [smoke-groq.mjs](healthbrowse/scripts/smoke-groq.mjs) | Groq provider smoke-check runner. |
| [staging-schema.mjs](healthbrowse/scripts/staging-schema.mjs) | Staging migration/schema build helpers. |
| [staging-worker.mjs](healthbrowse/scripts/staging-worker.mjs) | Staging Worker build/runtime helpers. |
| [test-sarvam.mjs](healthbrowse/scripts/test-sarvam.mjs) | Sarvam integration-check runner. |

</details>

<details>
<summary>HealthBrowse documentation and audit artifacts (30 files)</summary>

Design guides, capstone plans, dated reports, provenance and license text.

| File | Purpose |
|---|---|
| [ACCOUNTS.md](healthbrowse/docs/ACCOUNTS.md) | Account workflows and authentication documentation. |
| [DISEASE_FRAMEWORK.md](healthbrowse/docs/DISEASE_FRAMEWORK.md) | Medical information/deck framework documentation. |
| [QA_BOT.md](healthbrowse/docs/QA_BOT.md) | QA bot setup and usage guide. |
| [WORKSPACE.md](healthbrowse/docs/WORKSPACE.md) | Workspace behavior and interface documentation. |
| [answer-and-safety-policy.md](healthbrowse/docs/answer-and-safety-policy.md) | Answer/evidence and safety-policy documentation. |
| [hf-router-2026-11-28.json](healthbrowse/docs/audits/hf-router-2026-11-28.json) | Dated Hugging Face router audit artifact. |
| [buddy-behavior-and-security.md](healthbrowse/docs/buddy-behavior-and-security.md) | Buddy behavior and security design notes. |
| [ARCHITECTURE.md](healthbrowse/docs/capstone/ARCHITECTURE.md) | Capstone architecture documentation. |
| [EXPERIMENT_PLAN.md](healthbrowse/docs/capstone/EXPERIMENT_PLAN.md) | Capstone experiment plan; a plan is not execution evidence. |
| [PROJECT_PLAN.md](healthbrowse/docs/capstone/PROJECT_PLAN.md) | Capstone scope and project plan. |
| [README.md](healthbrowse/docs/capstone/README.md) | Capstone documentation entry point. |
| [clinical-buddy-prompt.md](healthbrowse/docs/clinical-buddy-prompt.md) | Clinician Buddy prompt specification. |
| [clinician-imaging.md](healthbrowse/docs/clinician-imaging.md) | Clinician imaging workflow and limits. |
| [cloudflare-staging.md](healthbrowse/docs/cloudflare-staging.md) | Cloudflare staging configuration guide. |
| [core-reasoning-contract.md](healthbrowse/docs/core-reasoning-contract.md) | Response reasoning/output contract. |
| [dark-theme-design.md](healthbrowse/docs/dark-theme-design.md) | Dark-theme design notes. |
| [education-and-support.md](healthbrowse/docs/education-and-support.md) | Education and support feature guide. |
| [OpenStax-CC-BY-4.0.txt](healthbrowse/docs/licenses/OpenStax-CC-BY-4.0.txt) | OpenStax CC BY 4.0 license/attribution text. |
| [maintenance.md](healthbrowse/docs/maintenance.md) | Source maintenance procedure. |
| [medical-retrieval.md](healthbrowse/docs/medical-retrieval.md) | Medical retrieval design and source handling. |
| [mobile-workspace.md](healthbrowse/docs/mobile-workspace.md) | Mobile workspace design and behavior. |
| [model-audit-2026-11-28.md](healthbrowse/docs/model-audit-2026-11-28.md) | Dated model-provider audit report. |
| [model-integration.md](healthbrowse/docs/model-integration.md) | Model integration and configuration guide. |
| [qwen-browser-buddy-staging-pilot.md](healthbrowse/docs/qwen-browser-buddy-staging-pilot.md) | Qwen browser/Buddy staging pilot instructions. |
| [red-teaming.md](healthbrowse/docs/red-teaming.md) | Adversarial evaluation procedure. |
| [red-team-2026-11-17.md](healthbrowse/docs/reports/red-team-2026-11-17.md) | Dated adversarial-response evaluation report. |
| [research-business.md](healthbrowse/docs/research-business.md) | Proposed research protocol, institution pilots and commercialization plan. |
| [retrieval-and-attachments.md](healthbrowse/docs/retrieval-and-attachments.md) | Retrieval and attachment design notes. |
| [source-provenance.json](healthbrowse/docs/source-provenance.json) | Tracked source attribution and provenance metadata. |
| [workers-ai-timeouts.md](healthbrowse/docs/workers-ai-timeouts.md) | Workers AI timeout diagnostics and configuration notes. |

</details>

<details>
<summary>HealthBrowse database and migrations (27 files)</summary>

Schema definitions, ordered migrations, generated snapshots and Supabase support.

| File | Purpose |
|---|---|
| [schema.ts](healthbrowse/db/schema.ts) | Application database table and relationship definitions. |
| [drizzle.config.ts](healthbrowse/drizzle.config.ts) | Drizzle schema and migration configuration. |
| [0000_bent_masked_marvel.sql](healthbrowse/drizzle/0000_bent_masked_marvel.sql) | Creates accounts, research history, bookmarks, chats and chat turns. |
| [0001_oval_charles_xavier.sql](healthbrowse/drizzle/0001_oval_charles_xavier.sql) | Creates per-user model-request rate-limit counters. |
| [0002_mysterious_lizard.sql](healthbrowse/drizzle/0002_mysterious_lizard.sql) | Adds account names, phone, avatar and timezone fields. |
| [0003_motionless_bedlam.sql](healthbrowse/drizzle/0003_motionless_bedlam.sql) | Adds the Buddy introduction-seen account flag. |
| [0004_silly_firelord.sql](healthbrowse/drizzle/0004_silly_firelord.sql) | Creates per-user Buddy session records. |
| [0005_messy_payback.sql](healthbrowse/drizzle/0005_messy_payback.sql) | Creates support requests with category, sentiment and status fields. |
| [0006_clinician_access.sql](healthbrowse/drizzle/0006_clinician_access.sql) | Clinician-access schema migration. |
| [0007_account_notifications.sql](healthbrowse/drizzle/0007_account_notifications.sql) | Account-notification schema migration. |
| [0008_clinician_imaging.sql](healthbrowse/drizzle/0008_clinician_imaging.sql) | Clinician-imaging schema migration. |
| [0009_license_scan_limit.sql](healthbrowse/drizzle/0009_license_scan_limit.sql) | Clinician-license scan-limit schema migration. |
| [0000_snapshot.json](healthbrowse/drizzle/meta/0000_snapshot.json) | Generated database schema snapshot for migration 0000. |
| [0001_snapshot.json](healthbrowse/drizzle/meta/0001_snapshot.json) | Generated database schema snapshot for migration 0001. |
| [0002_snapshot.json](healthbrowse/drizzle/meta/0002_snapshot.json) | Generated database schema snapshot for migration 0002. |
| [0003_snapshot.json](healthbrowse/drizzle/meta/0003_snapshot.json) | Generated database schema snapshot for migration 0003. |
| [0004_snapshot.json](healthbrowse/drizzle/meta/0004_snapshot.json) | Generated database schema snapshot for migration 0004. |
| [0005_snapshot.json](healthbrowse/drizzle/meta/0005_snapshot.json) | Generated database schema snapshot for migration 0005. |
| [0006_snapshot.json](healthbrowse/drizzle/meta/0006_snapshot.json) | Generated database schema snapshot for migration 0006. |
| [0007_snapshot.json](healthbrowse/drizzle/meta/0007_snapshot.json) | Generated database schema snapshot for migration 0007. |
| [0008_snapshot.json](healthbrowse/drizzle/meta/0008_snapshot.json) | Generated database schema snapshot for migration 0008. |
| [0009_snapshot.json](healthbrowse/drizzle/meta/0009_snapshot.json) | Generated database schema snapshot for migration 0009. |
| [_journal.json](healthbrowse/drizzle/meta/_journal.json) | Generated migration-order journal. |
| [README.md](healthbrowse/supabase/README.md) | Supabase configuration and migration documentation. |
| [medicine-links.json](healthbrowse/supabase/medicine-links.json) | Medicine-link seed/reference data. |
| [202611010001_healthbrowse.sql](healthbrowse/supabase/migrations/202611010001_healthbrowse.sql) | Supabase application schema migration. |
| [ownership.sql](healthbrowse/supabase/tests/ownership.sql) | SQL checks for record ownership/access rules. |

</details>

<details>
<summary>HealthBrowse QA workflows and reports (13 files)</summary>

Case sets, browser automation and stored QA outputs.

| File | Purpose |
|---|---|
| [audit-response.mjs](healthbrowse/qa/audit-response.mjs) | Audits response structure and evidence fields. |
| [cases.json](healthbrowse/qa/cases.json) | Application QA case definitions. |
| [clinician-decks-playwright.py](healthbrowse/qa/clinician-decks-playwright.py) | Browser automation for clinician-deck checks. |
| [general-model-cases.json](healthbrowse/qa/general-model-cases.json) | General-audience model QA cases. |
| [general-model-gateway.mjs](healthbrowse/qa/general-model-gateway.mjs) | QA runner for the general-model gateway. |
| [general-playwright.md](healthbrowse/qa/general-playwright.md) | General-audience browser-check instructions. |
| [general-playwright.py](healthbrowse/qa/general-playwright.py) | General-audience browser automation. |
| [huggingface-model-check.ipynb](healthbrowse/qa/huggingface-model-check.ipynb) | Hugging Face model-check notebook. |
| [red-team-cases.mjs](healthbrowse/qa/red-team-cases.mjs) | Adversarial-response case definitions. |
| [red-team.mjs](healthbrowse/qa/red-team.mjs) | Adversarial-response QA runner. |
| [2026-11-12-groq-qa.json](healthbrowse/qa/reports/2026-11-12-groq-qa.json) | Stored Groq QA results in machine-readable form. |
| [2026-11-12-groq-qa.md](healthbrowse/qa/reports/2026-11-12-groq-qa.md) | Stored narrative Groq QA report. |
| [research-desk-playwright.py](healthbrowse/qa/research-desk-playwright.py) | Research-desk browser automation. |

</details>

<details>
<summary>HealthBrowse regression tests and fixtures (112 files)</summary>

Regression coverage by topic; presence of a test file is not a passing test result.

| File | Purpose |
|---|---|
| [account-api.test.mjs](healthbrowse/tests/account-api.test.mjs) | Regression checks for account api. |
| [account-flows.test.mjs](healthbrowse/tests/account-flows.test.mjs) | Regression checks for account flows. |
| [account-notifications.test.mjs](healthbrowse/tests/account-notifications.test.mjs) | Regression checks for account notifications. |
| [account-utils.test.mjs](healthbrowse/tests/account-utils.test.mjs) | Regression checks for account utils. |
| [answer-contract.test.mjs](healthbrowse/tests/answer-contract.test.mjs) | Regression checks for answer contract. |
| [auth-config.test.mjs](healthbrowse/tests/auth-config.test.mjs) | Regression checks for auth config. |
| [broad-retrieval.test.mjs](healthbrowse/tests/broad-retrieval.test.mjs) | Regression checks for broad retrieval. |
| [browser-answer-client.test.mjs](healthbrowse/tests/browser-answer-client.test.mjs) | Regression checks for browser answer client. |
| [buddy-catalog.test.mjs](healthbrowse/tests/buddy-catalog.test.mjs) | Regression checks for buddy catalog. |
| [buddy-deck-evidence.test.mjs](healthbrowse/tests/buddy-deck-evidence.test.mjs) | Regression checks for buddy deck evidence. |
| [buddy-deck-intent.test.mjs](healthbrowse/tests/buddy-deck-intent.test.mjs) | Regression checks for buddy deck intent. |
| [buddy-deck-synthesis.test.mjs](healthbrowse/tests/buddy-deck-synthesis.test.mjs) | Regression checks for buddy deck synthesis. |
| [buddy-decks-view.test.mjs](healthbrowse/tests/buddy-decks-view.test.mjs) | Regression checks for buddy decks view. |
| [buddy-handoff.test.mjs](healthbrowse/tests/buddy-handoff.test.mjs) | Regression checks for buddy handoff. |
| [buddy-invitation.test.mjs](healthbrowse/tests/buddy-invitation.test.mjs) | Regression checks for buddy invitation. |
| [buddy-layout.test.mjs](healthbrowse/tests/buddy-layout.test.mjs) | Regression checks for buddy layout. |
| [buddy-overview-client.test.mjs](healthbrowse/tests/buddy-overview-client.test.mjs) | Regression checks for buddy overview client. |
| [buddy-policy.test.mjs](healthbrowse/tests/buddy-policy.test.mjs) | Regression checks for buddy policy. |
| [buddy-welcome.test.mjs](healthbrowse/tests/buddy-welcome.test.mjs) | Regression checks for buddy welcome. |
| [cardio-policy.test.mjs](healthbrowse/tests/cardio-policy.test.mjs) | Regression checks for cardio policy. |
| [care.test.mjs](healthbrowse/tests/care.test.mjs) | Regression checks for care. |
| [claim-check.test.mjs](healthbrowse/tests/claim-check.test.mjs) | Regression checks for claim check. |
| [clinical-end-to-end.test.mjs](healthbrowse/tests/clinical-end-to-end.test.mjs) | Regression checks for clinical end to end. |
| [clinical-engine.test.mjs](healthbrowse/tests/clinical-engine.test.mjs) | Regression checks for clinical engine. |
| [clinical-interaction.test.mjs](healthbrowse/tests/clinical-interaction.test.mjs) | Regression checks for clinical interaction. |
| [clinical-prompt-budget.test.mjs](healthbrowse/tests/clinical-prompt-budget.test.mjs) | Regression checks for clinical prompt budget. |
| [clinical-response-extras.test.mjs](healthbrowse/tests/clinical-response-extras.test.mjs) | Regression checks for clinical response extras. |
| [clinical-view.test.mjs](healthbrowse/tests/clinical-view.test.mjs) | Regression checks for clinical view. |
| [clinician-access.test.mjs](healthbrowse/tests/clinician-access.test.mjs) | Regression checks for clinician access. |
| [clinician-synthesis.test.mjs](healthbrowse/tests/clinician-synthesis.test.mjs) | Regression checks for clinician synthesis. |
| [dataset-profile.test.mjs](healthbrowse/tests/dataset-profile.test.mjs) | Regression checks for dataset profile. |
| [deepseek-evidence-integration.test.mjs](healthbrowse/tests/deepseek-evidence-integration.test.mjs) | Regression checks for deepseek evidence integration. |
| [deepseek-models.test.mjs](healthbrowse/tests/deepseek-models.test.mjs) | Regression checks for deepseek models. |
| [definition-relevance.test.mjs](healthbrowse/tests/definition-relevance.test.mjs) | Regression checks for definition relevance. |
| [diagnosis-response.test.mjs](healthbrowse/tests/diagnosis-response.test.mjs) | Regression checks for diagnosis response. |
| [discovery.test.mjs](healthbrowse/tests/discovery.test.mjs) | Regression checks for discovery. |
| [disease-framework.test.mjs](healthbrowse/tests/disease-framework.test.mjs) | Regression checks for disease framework. |
| [doctor-bot-personas.test.mjs](healthbrowse/tests/doctor-bot-personas.test.mjs) | Regression checks for doctor bot personas. |
| [documents.test.mjs](healthbrowse/tests/documents.test.mjs) | Regression checks for documents. |
| [education-evidence.test.mjs](healthbrowse/tests/education-evidence.test.mjs) | Regression checks for education evidence. |
| [education-visuals.test.mjs](healthbrowse/tests/education-visuals.test.mjs) | Regression checks for education visuals. |
| [evaluation-fixtures.test.mjs](healthbrowse/tests/evaluation-fixtures.test.mjs) | Regression checks for evaluation fixtures. |
| [evidence-packet-client.test.mjs](healthbrowse/tests/evidence-packet-client.test.mjs) | Regression checks for evidence packet client. |
| [evidence.test.mjs](healthbrowse/tests/evidence.test.mjs) | Regression checks for evidence. |
| [faq-workflow.test.mjs](healthbrowse/tests/faq-workflow.test.mjs) | Regression checks for faq workflow. |
| [grounded-v2-observed.json](healthbrowse/tests/fixtures/grounded-v2-observed.json) | Stored observed-output fixture for grounded-model checks. |
| [general-browser.test.mjs](healthbrowse/tests/general-browser.test.mjs) | Regression checks for general browser. |
| [general-question-intent.test.mjs](healthbrowse/tests/general-question-intent.test.mjs) | Regression checks for general question intent. |
| [grounded-model.test.mjs](healthbrowse/tests/grounded-model.test.mjs) | Regression checks for grounded model. |
| [grounded-observed.test.mjs](healthbrowse/tests/grounded-observed.test.mjs) | Regression checks for grounded observed. |
| [grounded-runner.test.mjs](healthbrowse/tests/grounded-runner.test.mjs) | Regression checks for grounded runner. |
| [health-questions.test.mjs](healthbrowse/tests/health-questions.test.mjs) | Regression checks for health questions. |
| [heart-visual.test.mjs](healthbrowse/tests/heart-visual.test.mjs) | Regression checks for heart visual. |
| [learning-decks.test.mjs](healthbrowse/tests/learning-decks.test.mjs) | Regression checks for learning decks. |
| [license-fixture.mjs](healthbrowse/tests/license-fixture.mjs) | Synthetic clinician-license test fixture. |
| [linked-studies.test.mjs](healthbrowse/tests/linked-studies.test.mjs) | Regression checks for linked studies. |
| [literature-agent-search.test.mjs](healthbrowse/tests/literature-agent-search.test.mjs) | Regression checks for literature agent search. |
| [literature-guidelines.test.mjs](healthbrowse/tests/literature-guidelines.test.mjs) | Regression checks for literature guidelines. |
| [literature-plan.test.mjs](healthbrowse/tests/literature-plan.test.mjs) | Regression checks for literature plan. |
| [llama-pilot.test.mjs](healthbrowse/tests/llama-pilot.test.mjs) | Regression checks for llama pilot. |
| [medical-contract.test.mjs](healthbrowse/tests/medical-contract.test.mjs) | Regression checks for medical contract. |
| [medical-retrieval.test.mjs](healthbrowse/tests/medical-retrieval.test.mjs) | Regression checks for medical retrieval. |
| [medline.test.mjs](healthbrowse/tests/medline.test.mjs) | Regression checks for medline. |
| [mobile-workflow.test.mjs](healthbrowse/tests/mobile-workflow.test.mjs) | Regression checks for mobile workflow. |
| [model-api.test.mjs](healthbrowse/tests/model-api.test.mjs) | Regression checks for model api. |
| [model-audit.test.mjs](healthbrowse/tests/model-audit.test.mjs) | Regression checks for model audit. |
| [model-cited.test.mjs](healthbrowse/tests/model-cited.test.mjs) | Regression checks for model cited. |
| [model-disablement.test.mjs](healthbrowse/tests/model-disablement.test.mjs) | Regression checks for model disablement. |
| [model-failover.test.mjs](healthbrowse/tests/model-failover.test.mjs) | Regression checks for model failover. |
| [model-selection-safety.test.mjs](healthbrowse/tests/model-selection-safety.test.mjs) | Regression checks for model selection safety. |
| [openbiollm.test.mjs](healthbrowse/tests/openbiollm.test.mjs) | Regression checks for openbiollm. |
| [pmc-fulltext.test.mjs](healthbrowse/tests/pmc-fulltext.test.mjs) | Regression checks for pmc fulltext. |
| [presentation-text.test.mjs](healthbrowse/tests/presentation-text.test.mjs) | Regression checks for presentation text. |
| [private-research.test.mjs](healthbrowse/tests/private-research.test.mjs) | Regression checks for private research. |
| [profile.test.mjs](healthbrowse/tests/profile.test.mjs) | Regression checks for profile. |
| [public-config.test.mjs](healthbrowse/tests/public-config.test.mjs) | Regression checks for public config. |
| [qa-bot.test.mjs](healthbrowse/tests/qa-bot.test.mjs) | Regression checks for qa bot. |
| [query-completion.test.mjs](healthbrowse/tests/query-completion.test.mjs) | Regression checks for query completion. |
| [query-input.test.mjs](healthbrowse/tests/query-input.test.mjs) | Regression checks for query input. |
| [reading-modes.test.mjs](healthbrowse/tests/reading-modes.test.mjs) | Regression checks for reading modes. |
| [red-team.test.mjs](healthbrowse/tests/red-team.test.mjs) | Regression checks for red team. |
| [research-activity.test.mjs](healthbrowse/tests/research-activity.test.mjs) | Regression checks for research activity. |
| [research-papers.test.mjs](healthbrowse/tests/research-papers.test.mjs) | Regression checks for research papers. |
| [research-safety.test.mjs](healthbrowse/tests/research-safety.test.mjs) | Regression checks for research safety. |
| [response-mode.test.mjs](healthbrowse/tests/response-mode.test.mjs) | Regression checks for response mode. |
| [result-enrichment.test.mjs](healthbrowse/tests/result-enrichment.test.mjs) | Regression checks for result enrichment. |
| [retry-control.test.mjs](healthbrowse/tests/retry-control.test.mjs) | Regression checks for retry control. |
| [safety-notification.test.mjs](healthbrowse/tests/safety-notification.test.mjs) | Regression checks for safety notification. |
| [safety-policy.test.mjs](healthbrowse/tests/safety-policy.test.mjs) | Regression checks for safety policy. |
| [sarvam-client.test.mjs](healthbrowse/tests/sarvam-client.test.mjs) | Regression checks for sarvam client. |
| [sarvam-evaluation.test.mjs](healthbrowse/tests/sarvam-evaluation.test.mjs) | Regression checks for sarvam evaluation. |
| [sarvam-provider.test.mjs](healthbrowse/tests/sarvam-provider.test.mjs) | Regression checks for sarvam provider. |
| [search-experience.test.mjs](healthbrowse/tests/search-experience.test.mjs) | Regression checks for search experience. |
| [search-startup.test.mjs](healthbrowse/tests/search-startup.test.mjs) | Regression checks for search startup. |
| [session-storage.test.mjs](healthbrowse/tests/session-storage.test.mjs) | Regression checks for session storage. |
| [settings-ui.test.mjs](healthbrowse/tests/settings-ui.test.mjs) | Regression checks for settings ui. |
| [seven-sections.test.mjs](healthbrowse/tests/seven-sections.test.mjs) | Regression checks for seven sections. |
| [source-labels.test.mjs](healthbrowse/tests/source-labels.test.mjs) | Regression checks for source labels. |
| [staging-worker.test.mjs](healthbrowse/tests/staging-worker.test.mjs) | Regression checks for staging worker. |
| [staging-workspace.test.mjs](healthbrowse/tests/staging-workspace.test.mjs) | Regression checks for staging workspace. |
| [support-inbox.test.mjs](healthbrowse/tests/support-inbox.test.mjs) | Regression checks for support inbox. |
| [support-pages.test.mjs](healthbrowse/tests/support-pages.test.mjs) | Regression checks for support pages. |
| [terminology.test.mjs](healthbrowse/tests/terminology.test.mjs) | Regression checks for terminology. |
| [theme-contrast.test.mjs](healthbrowse/tests/theme-contrast.test.mjs) | Regression checks for theme contrast. |
| [topic-figure.test.mjs](healthbrowse/tests/topic-figure.test.mjs) | Regression checks for topic figure. |
| [topic-scope.test.mjs](healthbrowse/tests/topic-scope.test.mjs) | Regression checks for topic scope. |
| [worker-assets.test.mjs](healthbrowse/tests/worker-assets.test.mjs) | Regression checks for worker assets. |
| [worker-retrieval.test.mjs](healthbrowse/tests/worker-retrieval.test.mjs) | Regression checks for worker retrieval. |
| [worker-runtime.test.mjs](healthbrowse/tests/worker-runtime.test.mjs) | Regression checks for worker runtime. |
| [workers-ai-rest-probe.test.mjs](healthbrowse/tests/workers-ai-rest-probe.test.mjs) | Regression checks for workers ai rest probe. |
| [workers-flash-fallback.test.mjs](healthbrowse/tests/workers-flash-fallback.test.mjs) | Regression checks for workers flash fallback. |
| [workspace-api.test.mjs](healthbrowse/tests/workspace-api.test.mjs) | Regression checks for workspace api. |

</details>

<details>
<summary>Clinician imaging service (9 files)</summary>

Imaging-service code, model-bundle utilities and its checks.

| File | Purpose |
|---|---|
| [.dockerignore](healthbrowse/imaging/.dockerignore) | Exclusions from the container build context. |
| [Dockerfile](healthbrowse/imaging/Dockerfile) | Container build for the imaging service. |
| [bundle.py](healthbrowse/imaging/bundle.py) | MONAI model-bundle handling helpers. |
| [documents.py](healthbrowse/imaging/documents.py) | Imaging-document/report handling helpers. |
| [download_bundle.py](healthbrowse/imaging/download_bundle.py) | Downloads configured MONAI bundles. |
| [requirements.txt](healthbrowse/imaging/requirements.txt) | Imaging-service Python dependencies. |
| [service.py](healthbrowse/imaging/service.py) | Imaging-service API implementation. |
| [test_workflow.py](healthbrowse/imaging/test_workflow.py) | Regression checks for the imaging workflow. |
| [volumes.py](healthbrowse/imaging/volumes.py) | Medical image-volume handling utilities. |

</details>

<details>
<summary>Research inference, training and evaluation (42 files)</summary>

Adapter training/serving, evaluation harnesses, historical notebooks and release audits.

| File | Purpose |
|---|---|
| [Dockerfile](healthbrowse/inference/Dockerfile) | Container build for the research inference endpoint. |
| [HealthBrowse_Adapter_Evaluation_Colab.ipynb](healthbrowse/inference/HealthBrowse_Adapter_Evaluation_Colab.ipynb) | Colab notebook for base/adapter evaluation. |
| [HealthBrowse_Grounded_V2_Colab.ipynb](healthbrowse/inference/HealthBrowse_Grounded_V2_Colab.ipynb) | Historical grounded-gateway evaluation; opening note records failed release criteria. |
| [HealthBrowse_Llama_QLoRA_Colab.ipynb](healthbrowse/inference/HealthBrowse_Llama_QLoRA_Colab.ipynb) | Colab notebook for the Llama QLoRA research workflow. |
| [adapter_artifact.py](healthbrowse/inference/adapter_artifact.py) | Adapter-artifact verification and archive handling. |
| [audit_evaluation.py](healthbrowse/inference/audit_evaluation.py) | Audits adapter-evaluation result artifacts. |
| [audit_grounded_evaluation.py](healthbrowse/inference/audit_grounded_evaluation.py) | Audits grounded-gateway evaluation artifacts. |
| [colab-qlora.md](healthbrowse/inference/colab-qlora.md) | QLoRA experiment setup and execution guide. |
| [compose.research.yml](healthbrowse/inference/compose.research.yml) | Research inference container configuration. |
| [evaluate_adapter.py](healthbrowse/inference/evaluate_adapter.py) | Compares base-model and adapter responses. |
| [cases.json](healthbrowse/inference/evaluation-v2/cases.json) | Second-version grounded evaluation cases. |
| [evaluation-v2/manifest.json](healthbrowse/inference/evaluation-v2/manifest.json) | Second-version evaluation fixture metadata. |
| [evaluation/manifest.json](healthbrowse/inference/evaluation/manifest.json) | Adapter evaluation fixture metadata. |
| [production-cases.jsonl](healthbrowse/inference/evaluation/production-cases.jsonl) | Production-style evaluation prompts/fixtures. |
| [review-packet.jsonl](healthbrowse/inference/evaluation/review-packet.jsonl) | Evaluation cases prepared for response review. |
| [evaluation_checks.py](healthbrowse/inference/evaluation_checks.py) | Shared evaluation validation checks. |
| [grounded-v2.md](healthbrowse/inference/grounded-v2.md) | Grounded-pipeline experiment and audit guidance. |
| [merge_adapter.py](healthbrowse/inference/merge_adapter.py) | Merges an adapter with compatible base weights. |
| [model_settings.py](healthbrowse/inference/model_settings.py) | Research-model configuration helpers. |
| [prepare_research_data.py](healthbrowse/inference/prepare_research_data.py) | Prepares data for research adapter training. |
| [private-endpoint.md](healthbrowse/inference/private-endpoint.md) | Private research endpoint configuration guide. |
| [llama3-general-research-002-evaluation.json](healthbrowse/inference/releases/llama3-general-research-002-evaluation.json) | Stored base/adapter evaluation audit data. |
| [llama3-general-research-002-evaluation.md](healthbrowse/inference/releases/llama3-general-research-002-evaluation.md) | Base/adapter evaluation findings and limitations. |
| [llama3-general-research-002-grounded-v2-evaluation.json](healthbrowse/inference/releases/llama3-general-research-002-grounded-v2-evaluation.json) | Stored second-version grounded evaluation audit data. |
| [llama3-general-research-002-grounded-v2-evaluation.md](healthbrowse/inference/releases/llama3-general-research-002-grounded-v2-evaluation.md) | Second-version grounded evaluation findings and limitations. |
| [llama3-general-research-002.json](healthbrowse/inference/releases/llama3-general-research-002.json) | Research adapter release manifest; not evidence of clinical approval. |
| [requirements.txt](healthbrowse/inference/requirements.txt) | Research training/inference Python dependencies. |
| [run_grounded_pipeline.py](healthbrowse/inference/run_grounded_pipeline.py) | Runner for model-plus-gateway evaluation. |
| [serve.py](healthbrowse/inference/serve.py) | Research-model inference service. |
| [structured_output.py](healthbrowse/inference/structured_output.py) | Structured generation/output-format helpers. |
| [test_colab_checkout.py](healthbrowse/inference/test_colab_checkout.py) | Regression checks for colab checkout. |
| [test_colab_notebook.py](healthbrowse/inference/test_colab_notebook.py) | Regression checks for colab notebook. |
| [test_evaluation_audit.py](healthbrowse/inference/test_evaluation_audit.py) | Regression checks for evaluation audit. |
| [test_evaluation_workflow.py](healthbrowse/inference/test_evaluation_workflow.py) | Regression checks for evaluation workflow. |
| [test_grounded_audit.py](healthbrowse/inference/test_grounded_audit.py) | Regression checks for grounded audit. |
| [test_research_data.py](healthbrowse/inference/test_research_data.py) | Regression checks for research data. |
| [test_serving.py](healthbrowse/inference/test_serving.py) | Regression checks for serving. |
| [test_structured_output.py](healthbrowse/inference/test_structured_output.py) | Regression checks for structured output. |
| [test_text_environment.py](healthbrowse/inference/test_text_environment.py) | Regression checks for text environment. |
| [test_training_data.py](healthbrowse/inference/test_training_data.py) | Regression checks for training data. |
| [test_training_launcher.py](healthbrowse/inference/test_training_launcher.py) | Regression checks for training launcher. |
| [train_adapter.py](healthbrowse/inference/train_adapter.py) | Research LoRA/QLoRA adapter-training launcher. |

</details>

<details>
<summary>Cardiology policy study (5 files)</summary>

Research-study code, cases and stored smoke output.

| File | Purpose |
|---|---|
| [README.md](healthbrowse/inference/cardio-policy/README.md) | Cardiology policy-study documentation. |
| [index_figures.py](healthbrowse/inference/cardio-policy/index_figures.py) | Builds the cardiology figure index. |
| [questions.tsv](healthbrowse/inference/cardio-policy/questions.tsv) | Cardiology study question data. |
| [smoke-results.json](healthbrowse/inference/cardio-policy/smoke-results.json) | Stored cardiology-study smoke-check output. |
| [study.mjs](healthbrowse/inference/cardio-policy/study.mjs) | Cardiology policy-study command-line workflow. |

</details>

<details>
<summary>NNDSS experiments and outputs (11 files)</summary>

Surveillance-data preparation/training notebooks and stored result artifacts.

| File | Purpose |
|---|---|
| [CDC_NNDSS_Buddy_Adapters.ipynb](healthbrowse/inference/nndss/CDC_NNDSS_Buddy_Adapters.ipynb) | CDC NNDSS/Buddy adapter experiment notebook. |
| [HealthBrowse_DeepSeek_8B_Corrected_Kaggle.ipynb](healthbrowse/inference/nndss/HealthBrowse_DeepSeek_8B_Corrected_Kaggle.ipynb) | Corrected DeepSeek 8B Kaggle experiment notebook. |
| [README.md](healthbrowse/inference/nndss/README.md) | NNDSS dataset, experiment and evaluation documentation. |
| [benchmark-snapshot.json](healthbrowse/inference/nndss/benchmark-snapshot.json) | Stored NNDSS benchmark snapshot. |
| [prepare.py](healthbrowse/inference/nndss/prepare.py) | NNDSS data-preparation pipeline. |
| [carry-forward-fallback-2026.json](healthbrowse/inference/nndss/results/carry-forward-fallback-2026.json) | Stored carry-forward fallback benchmark results. |
| [carry-forward-fallback-protocol.json](healthbrowse/inference/nndss/results/carry-forward-fallback-protocol.json) | Carry-forward benchmark protocol metadata. |
| [validation_metrics.json](healthbrowse/inference/nndss/results/deepseek-8b-corrected/validation_metrics.json) | Stored corrected DeepSeek validation metrics. |
| [validation_predictions.csv](healthbrowse/inference/nndss/results/deepseek-8b-corrected/validation_predictions.csv) | Stored corrected DeepSeek validation predictions. |
| [test_nndss.py](healthbrowse/inference/nndss/test_nndss.py) | Regression checks for nndss. |
| [train.py](healthbrowse/inference/nndss/train.py) | NNDSS model-training workflow. |

</details>

<details>
<summary>Model lab documentation and configuration (9 files)</summary>

Standalone research package documentation, dependencies and configuration.

| File | Purpose |
|---|---|
| [.env.example](healthbrowse_model_lab/.env.example) | Example model-lab environment configuration. |
| [.gitignore](healthbrowse_model_lab/.gitignore) | Subproject exclusions for generated/local files. |
| [DATASET.md](healthbrowse_model_lab/DATASET.md) | Model-lab data formats, provenance and preparation guidance. |
| [Dockerfile](healthbrowse_model_lab/Dockerfile) | Model-lab container build definition. |
| [EVALUATION.md](healthbrowse_model_lab/EVALUATION.md) | Model-lab evaluation protocol and interpretation guidance. |
| [MODEL_CARD.md](healthbrowse_model_lab/MODEL_CARD.md) | Model-lab intended-use, limitations and model documentation. |
| [README.md](healthbrowse_model_lab/README.md) | Research model-lab setup and command guide. |
| [llama3-8b-qlora.json](healthbrowse_model_lab/configs/llama3-8b-qlora.json) | Llama 3 8B QLoRA experiment configuration. |
| [pyproject.toml](healthbrowse_model_lab/pyproject.toml) | Python package metadata, dependencies and entry points. |

</details>

<details>
<summary>Model lab data and benchmark assets (8 files)</summary>

Corpus, provenance, illustrative examples and benchmark cases.

| File | Purpose |
|---|---|
| [OpenStax-CC-BY-4.0.txt](healthbrowse_model_lab/data/OpenStax-CC-BY-4.0.txt) | OpenStax source license and attribution text. |
| [corpus-manifest.json](healthbrowse_model_lab/data/corpus-manifest.json) | Education-corpus provenance and manifest metadata. |
| [education-corpus.jsonl.gz](healthbrowse_model_lab/data/education-corpus.jsonl.gz) | Compressed education passage corpus. |
| [audience-pairs.jsonl](healthbrowse_model_lab/data/examples/audience-pairs.jsonl) | Illustrative General/Clinician response pairs. |
| [train.jsonl](healthbrowse_model_lab/data/examples/train.jsonl) | Illustrative training records. |
| [validation.jsonl](healthbrowse_model_lab/data/examples/validation.jsonl) | Illustrative validation records. |
| [middle-ear-pressure.jsonl](healthbrowse_model_lab/data/review/middle-ear-pressure.jsonl) | Middle-ear-pressure review examples. |
| [benchmark.jsonl](healthbrowse_model_lab/evaluation/benchmark.jsonl) | Model-lab benchmark cases. |

</details>

<details>
<summary>Model lab Python package (13 files)</summary>

Training, preference optimization, retrieval, serving and validation code.

| File | Purpose |
|---|---|
| [__init__.py](healthbrowse_model_lab/hb_model_lab/__init__.py) | Python package initializer. |
| [api.py](healthbrowse_model_lab/hb_model_lab/api.py) | Model-lab inference API. |
| [check_dpo_adapter.py](healthbrowse_model_lab/hb_model_lab/check_dpo_adapter.py) | Checks DPO adapter artifacts and responses. |
| [cli.py](healthbrowse_model_lab/hb_model_lab/cli.py) | Model-lab command-line interface. |
| [contracts.py](healthbrowse_model_lab/hb_model_lab/contracts.py) | Query/answer contracts and validation. |
| [data.py](healthbrowse_model_lab/hb_model_lab/data.py) | Dataset loading, hashing and split validation. |
| [dpo.py](healthbrowse_model_lab/hb_model_lab/dpo.py) | Direct Preference Optimization training implementation. |
| [evaluation.py](healthbrowse_model_lab/hb_model_lab/evaluation.py) | Model-lab response evaluation implementation. |
| [preferences.py](healthbrowse_model_lab/hb_model_lab/preferences.py) | Preference-pair construction and validation. |
| [prompts.py](healthbrowse_model_lab/hb_model_lab/prompts.py) | Audience-specific model prompt construction. |
| [retrieval.py](healthbrowse_model_lab/hb_model_lab/retrieval.py) | Research corpus retrieval helpers. |
| [runtime.py](healthbrowse_model_lab/hb_model_lab/runtime.py) | Model/adapter loading and generation runtime. |
| [training.py](healthbrowse_model_lab/hb_model_lab/training.py) | Supervised adapter-training implementation. |

</details>

<details>
<summary>Model lab notebooks and regression checks (8 files)</summary>

Research pilots, review notebooks and package checks.

| File | Purpose |
|---|---|
| [Buddy_DPO_Adapter_Check.ipynb](healthbrowse_model_lab/notebooks/Buddy_DPO_Adapter_Check.ipynb) | DPO adapter inspection notebook. |
| [HealthBrowse_Audience_Pairs_Pilot.ipynb](healthbrowse_model_lab/notebooks/HealthBrowse_Audience_Pairs_Pilot.ipynb) | Small audience-pair adaptation and development comparison. |
| [HealthBrowse_Blind_Ten_Question_Review.ipynb](healthbrowse_model_lab/notebooks/HealthBrowse_Blind_Ten_Question_Review.ipynb) | Blinded ten-question response-review workflow. |
| [HealthBrowse_Compare_Ear_Pressure.ipynb](healthbrowse_model_lab/notebooks/HealthBrowse_Compare_Ear_Pressure.ipynb) | Base/adapter ear-pressure response comparison. |
| [HealthBrowse_Ear_Pressure_Pilot.ipynb](healthbrowse_model_lab/notebooks/HealthBrowse_Ear_Pressure_Pilot.ipynb) | Small ear-pressure adaptation pilot. |
| [HealthBrowse_Medical_Model_Lab.ipynb](healthbrowse_model_lab/notebooks/HealthBrowse_Medical_Model_Lab.ipynb) | Model-lab training and evaluation notebook. |
| [test_model_lab.py](healthbrowse_model_lab/tests/test_model_lab.py) | Regression checks for model lab. |
| [test_preferences.py](healthbrowse_model_lab/tests/test_preferences.py) | Regression checks for preferences. |

</details>

