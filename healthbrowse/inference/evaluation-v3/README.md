# Gateway evaluation checkpoint v3

This directory records source hashes for the staging evidence-retrieval and nutrition changes. The original v2 manifest and its eight research cases and six negative controls remain unchanged.

The v3 manifest is **a code checkpoint, not a completed new medical-quality evaluation**. Its hash values identify modified source files, while past v2 model results apply only to the prior gateway revision.

Before releasing this version, run a new evaluation that includes scabies-treatment accuracy, general nutrition questions, unsupported dietary cure claims, provider failover, safety, and reference coverage. Keep those outputs in a new run directory with a new model/runtime manifest.

The repository's frozen v2 evaluation checks can flag this update as an expected source-hash mismatch until evaluation versioning is reviewed. Do not silently replace the original v2 manifest or claim that prior clinical findings were reproduced.
