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
