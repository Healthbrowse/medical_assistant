# Private research imaging in Buddy

Approved clinicians choose **Clinicians → Buddy → Private imaging and reports** on staging. Medical Browser continues to use the existing clinician research model. The Upload button requests explicit confirmation of de-identification. For a CT volume, confirm abdominal anatomy and Hounsfield units. A reading-mode change alone cannot grant access.

| Input | Research output |
| --- | --- |
| NIfTI-1 (.nii or .nii.gz), oriented 3D abdominal CT in millimetres | MONAI Model Zoo spleen CT segmentation v0.6.1. Buddy displays predicted spleen-mask volume in mL on the resampled grid. |
| ZIP containing one consistently oriented and spaced classic DICOM CT series | Converts uncompressed signed or unsigned 16-bit monochrome slices to a fresh RAS volume, then runs the same bundle. Remove private tags, identifiers, burned-in labels and set the de-identification flags. |
| Individual classic CT DICOM slice | Acknowledges the slice and requests a full series for volumetry. |
| PNG, JPEG or PDF report | Local text parsing or English OCR, page count and a fixed vocabulary of recognized terms. These files do not yield a CT segmentation. |

These research measurements have no clinical diagnostic clearance. The workflow has a 24 MiB upload limit, 64 MiB expansion limit and a bounded voxel grid. It supports one CPU job at a time. A single public literature question explains the method. The measured value stays in Buddy. The existing retrieval, model attribution, source checks and fallback remain active. Open-i/MedPix examples and the NCI IDC abdominal CT collection are displayed separately as research resources.

## Private deployment on an existing CPU host

Build the image from the **healthbrowse** directory with `docker build -t healthbrowse-monai ./imaging`. The Dockerfile installs MONAI Core, the CPU-compatible MONAI Deploy App SDK, Tesseract, and a pinned pretrained Model Zoo bundle. It verifies digests and includes the upstream licenses. The running container needs no outbound model or document API. The service expects x86-64 Linux, Python 3.12, and a writable temporary directory. Allocate sufficient RAM for the bounded image and sliding-window inference. The prototype has been tested with synthetic inputs.

1. Set a random `MONAI_SERVICE_TOKEN` in the private host's secret manager. Run the image with `docker run --rm --read-only --tmpfs /tmp:rw,nosuid,nodev,size=512m --cap-drop ALL --security-opt no-new-privileges -p 127.0.0.1:8080:8080 -e MONAI_SERVICE_TOKEN healthbrowse-monai`. Run the tunnel connector on that same host. Keep the service off public interfaces.
2. Register the loopback target and port 8080 as an HTTP Cloudflare VPC Service on that private tunnel. Bind the service as `MONAI_SERVICE` for the staging Worker. Set the same token as a staging Worker secret. Keep the public app on its existing HTTPS workers.dev address. The VPC target is fixed at the binding; the application accepts no user-provided upstream URLs. See [Cloudflare VPC Services](https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/).
3. Set `CLINICIAN_DOCUMENT_KEY` as a separate staging Worker secret containing exactly 32 cryptographically random bytes encoded as standard base64. Back up the key securely. Re-encrypt stored documents before retiring it. For a branch preview use isolated staging bindings, never a production database. Use Workers Builds root `healthbrowse`, build command `npm run build`, and the preview deploy command.
4. Staging bootstrap applies migrations 0008 and 0009. Keep the existing `CLINICIAN_REVIEWER_IDS` setting. A missing service or key produces an unavailable response. Existing grants and reviewer decisions remain intact.

A deployment-specific VPC service ID is required in the staging environment, e.g. `"vpc_services": [{"binding":"MONAI_SERVICE","service_id":"<your staging VPC service ID>"}]`. A branch build alone does not provision a machine, tunnel, service ID or secrets.

## Credential verification and privacy

An applicant selects a clear PDF, JPEG or PNG up to 4 MiB. The authenticated Worker sends bytes to the private OCR route and returns candidate fields for correction. It issues a short-lived proof bound to the account, issuer, file type and file digest. Submission stores the approved scan format with its application revision as AES-GCM ciphertext in private D1 chunks. The reviewer downloads the document through an authenticated no-store endpoint and verifies the registration against the issuing authority before deciding. OCR never approves anyone. Prior applications with no scan remain reviewable. An account with a legacy grant and no registration can opt into credential review from its account page. Submitting pauses the legacy grant until the reviewer decides.

The Worker rechecks the approved D1 registration and agreement at imaging entry and rechecks the decision after inference. The private audit record ties the Supabase issuer, subject, approval revision and event to an encrypted snapshot of the registration, jurisdiction and status. It records neither file names nor images, OCR text, diagnoses or measurements. Service output is restricted to known fields. Clinical files never enter Buddy chat history. Standard staging Buddy document attachments return locally matched, cited passages. Supabase continues to manage account authentication.

Desk acceptance is keyed by issuer, user and agreement version. A server-generated UTC timestamp survives sign-out, browser changes and retries. Existing same-version acknowledgements are migrated on first use, with the migration time recorded for legacy accounts. Guest UI uses its own local storage key. Update `dist/agreement-version.js` when changing the agreement text.

## Verification

From `healthbrowse`, run `npm test`. In the image's Python environment, set `MONAI_BUNDLE_DIR` to the pinned bundle directory and run `python -m unittest discover -s imaging -v` from the repository's healthbrowse directory. The Python tests exercise actual OCR and real pretrained CPU inference on a synthetic volume. No patient or real credential data is needed.

## Staging report review and credential routing

In Buddy use the attachment button to choose up to three de-identified documents. Review and correct each extract, then confirm each attachment. Closing the review cancels the rest of the queue. For a scanned PDF, use an OCR text layer or a reviewed transcription. For an image, check any browser OCR against the original. The private MONAI service described above remains a separate workflow.

The staging attachment panel groups English excerpts by the wording used in the report. Each excerpt has a document number and page, section or slide. The categories distinguish statements, suggestions, possibilities, explicit negatives and phrases needing review. They carry no probability, clinical validation or urgency ranking. Extraction can miss context across lines, tables or pages. Compare every item with the complete report. Raw imaging, ECG traces and EEG waveforms cannot be interpreted here.

Select a prepared question or choose **Draft a combined question**. When an on-device LanguageModel is already available, it selects two questions using category counts and fixed templates only. No model download is requested. Unsupported devices and invalid outputs use fixed questions. Questions remain editable. Only pressing Send invokes the existing Buddy request flow.

### Multi-authority access checks

The authority selector offers the national register in India, the UK GMC, the Medical Board of California, Ontario CPSO and the Medical Board of Australia. Reviewer links open public resources without appending applicant information. Free-text authorities, including other state councils, remain eligible for manual review. A missing result does not establish ineligibility. Confirm the exact issuing body and applicant identity separately.

Automatic decisions are off by default. The public register links provide no automated verification. An organization operating an authorized private verification adapter can bind it as CREDENTIAL_REGISTRY and set CREDENTIAL_AUTOMATION to verified-only on staging. Do not enable this against a test adapter on a shared workspace. Existing scan proof, encryption, authentication and reviewer controls still apply.

The private service contract is a POST to /v1/verify with the exact authority code and label, registration, full name, issuer, account subject, application revision, base64 SHA-256 of the submitted scan and a fresh challenge. The service must independently authenticate the applicant and check the document and current primary register. It must bind its response to every request field. Required JSON fields are primarySource, identityVerified, documentVerified and uniqueMatch (all true), checkedAt (Unix milliseconds within five minutes), an opaque receipt and status. Keep the underlying verification record in the private credential service. No raw scan or email is sent by this adapter.

Only first applications from non-reviewers are eligible. Active, unrestricted registrations with future validUntil (Unix milliseconds) can receive a staging research grant. Grants expire within 24 hours and return to manual review on the next account access check. A definitive revoked or suspended registration with final set to true can deny the application. Conflicts, incomplete responses, unknown statuses, outages and resubmissions stay with a reviewer. The system never issues, withdraws or changes a professional licence. The verifier does not continuously poll registries. Reviewers retain immediate access revocation.

Run npm test and, after npm run build, run python qa/interface-language.py with the optional Chromium executable path. Registry tests use simulated attestations. The clinical cases test preservation of report text. The cardiac question bank is a negative control for invented findings. The separate OncoUQ experiment remains an offline research check.
