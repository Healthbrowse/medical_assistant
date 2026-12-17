"""Offline noncommercial research check. Run with python -I qa/verify_oncouq.py DATA_DIR.

Keep the original oncouq.py, three CSVs, sha256.json and mri_source.xlsx
together outside the repository. Only the reviewed runner digest is accepted.
Run from healthbrowse with Python 3.12 and the tested dependencies
numpy 2.3.5, pandas 2.2.3, scipy 1.17.0, scikit-learn 1.8.0, openpyxl 3.1.5,
threadpoolctl 3.6.0 and matplotlib 3.10.8. Use original filenames and bytes.
The supplied experiment API runs in memory without the CLI plotting module.
Exit zero means the fixed research results reproduced within tolerance.
Stability across widths does not establish clinical validity. Both paired
AUROC and Brier difference intervals include zero. MRI is a separate cohort.
The volume AUROC rounds to 0.583 and Wilson coverage bounds to 78.1–92.5%.

Sources for Three views, one scan
Aerts et al. TCIA NSCLC-Radiomics v4, doi:10.7937/K9/TCIA.2015.PF0M9REI
(CC BY-NC 3.0). Follow TCIA and provider terms. Keep inputs private.
Open-radiomics, Namdar et al. doi:10.1186/s12880-025-01855-2
and Wagner et al. doi:10.1007/s00234-021-02813-9.
McDonald, Test-retest Raw Data, doi:10.6084/m9.figshare.28548740.v1 (CC BY 4.0).

No clinical inputs, network, generated files, patient output or Worker imports.
"""
import hashlib
import json
import sys
from pathlib import Path
from types import ModuleType

import numpy as np
import pandas as pd
from scipy.stats import binomtest
from sklearn.metrics import roc_auc_score
from threadpoolctl import threadpool_limits

RUNNER = "e1a208739f8b764e8eb1c635cae8b47c85f1dcaa357318539ef6b0f0f1800e59"
WORKBOOK = "598541d6ebc087f302fff3157be187ab13a5c87a3825642e46d11e9d4f946e15"
TABLES = {
    "ct_views.csv": "1bbe9e107283714c12422496290487855fd4e6d65d5434024564a0c008f1bd14",
    "outcomes.csv": "d2225a30beef8e04af467d14670c24e3f3de8558a5732b7746578d1c5829cb3e",
    "pairs.csv": "999381d2455186c6359cfc627298c028ca43bbd56df8aa274920fa407269f46a",
}


def checked(path, digest):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f"Unexpected bytes in {path.name}")
    return data


def require(ok, label):
    if not ok:
        raise ValueError(f"Research check failed for {label}")


def verify(root):
    require(json.loads((root / "sha256.json").read_text()) == TABLES, "manifest")
    for name, digest in TABLES.items():
        checked(root / name, digest)
    checked(root / "mri_source.xlsx", WORKBOOK)
    source = checked(root / "oncouq.py", RUNNER)
    # Execute only the exact audited bytes, never an adjacent module or cached pyc.
    study = ModuleType("_verified_oncouq")
    sys.modules[study.__name__] = study
    exec(compile(source, "oncouq.py", "exec"), study.__dict__)
    views, outcomes, pairs = study.load(root)
    book = pd.read_excel(root / "mri_source.xlsx", sheet_name="Primary Tumors")
    primary = book.dropna(subset=["ID"])
    require(len(primary) == 36 and primary.Structure.eq("GTV_P").all(), "MRI source")
    unique = primary.drop_duplicates("ID", keep=False).drop(columns="Structure")
    require(len(unique) == 34 and pairs.id.is_unique, "MRI duplicates")
    require(np.allclose(unique.to_numpy(float), pairs.to_numpy(float), rtol=1e-12),
            "MRI pairing")
    require(len(views) == 1266 and len(outcomes) == 422, "source sizes")
    counts = views.groupby("id").nunique()
    require(counts[["volume_mm3", "p10"]].eq(1).all().all(), "CT controls")
    require(counts.drop(columns=["volume_mm3", "p10"]).eq(3).all().all(), "CT views")
    eligible = outcomes[(outcomes.days.ge(730) | outcomes.event.eq(1)) & outcomes.no_gtv.eq(0)]
    truth = (eligible.days.le(730) & eligible.event.eq(1)).astype(int)
    truth.index = eligible.id
    require(len(truth) == 420 and truth.sum() == 251, "endpoint")
    tables, meta = study.experiment(root, seed=2026, draws=1000, repeats=100)
    split = tables["split"].set_index("id", verify_integrity=True)
    require(split.split.value_counts().to_dict() == {"fit": 252, "cal": 84, "test": 84}
            and split.y.sort_index().equals(truth.sort_index()), "patient split")
    cases = tables["cases"].set_index("id", verify_integrity=True)
    require(cases.y.sort_index().equals(split[split.split == "test"].y.sort_index()), "test")
    require(meta["usable_draws"] == 1000 and tables["intervals"].valid.eq(2000).all(),
            "bootstrap counts")
    report = {}

    def check(label, actual, target, tolerance=0.000005):
        values = np.asarray(actual, dtype=float)
        require(values.shape == np.shape(target) and np.allclose(
            values, target, atol=tolerance, rtol=0), label)
        report[label] = values.round(6).tolist()

    perf = tables["performance"].set_index("model")
    for model, expected in [("plain", [.534884, .263188, .064275, 13]),
                            ("paired", [.539421, .259581, .015496, 2])]:
        p = cases[[f"{model}_{w}" for w in (15, 25, 35)]].to_numpy()
        check(model + "_auc_brier_range_flips", [
            roc_auc_score(cases.y, p[:, 1]), np.mean((p[:, 1] - cases.y) ** 2),
            np.ptp(p, axis=1).mean(), ((p.min(1) < .5) & (p.max(1) >= .5)).sum()
        ], expected)
    check("volume_auc_brier", perf.loc["volume", ["auc", "brier"]], [.582530, .251903])
    check("paired_mean_observed_slope", perf.loc["paired", ["mean_p", "prevalence", "cal_slope"]],
          [.596774, .511905, .373150])
    check("delta_auc_brier_range_95ci", tables["intervals"].set_index("metric").loc[
        ["delta_auc", "delta_brier", "delta_range"], ["lo", "hi"]],
        [[-.028929, .036052], [-.009364, .001721], [-.055815, -.041329]])
    conf = tables["conformal"].query("alpha == 0.1").set_index(["model", "method"])
    check("paired_max_hits_both_single_errors", conf.loc[
        ("paired", "paired_max"), ["hits", "both", "single", "singleton_errors"]],
        [73, 58, 26, 11])
    check("coverage_wilson95", binomtest(73, 84).proportion_ci(method="wilson"),
          [.780539, .925278])
    groups = tables["groups"].query("group == 'outcome' and method == 'paired_max'")
    check("hits_survival_death", groups.sort_values("value").hits, [30, 43])
    check("variance_shares", cases[["refit_var", "setting_var", "interaction_var"]].sum()
          / cases.total_var.sum(), [.969454, .018865, .011681])
    repeats = tables["repeats"].query("model == 'paired'")
    require(len(repeats) == 100, "repeat count")
    check("split_auc_p05_median_p95", repeats.auc.quantile([.05, .5, .95]),
          [.540878, .626801, .707768])
    check("retained_n_errors_fn", tables["selection"].set_index("score").loc[
        ["range", "boot_sd"], ["kept", "errors_kept", "fn_kept"]], [[63, 27, 6], [63, 32, 2]])
    check("mri_adc_difference_volume_ratio", tables["agreement"].set_index("feature").loc[
        ["mean", "volume"], ["lower", "bias", "upper"]],
        [[-.348157, .011751, .371659], [.704420, .958256, 1.303561]])
    return {"research_only": True, "clinical_use": False, "checks": report}


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Provide one offline research directory")
    with threadpool_limits(limits=1):
        print(json.dumps(verify(Path(sys.argv[1])), allow_nan=False, indent=2))
