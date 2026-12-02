import io
import os
import unittest
import zipfile
from unittest.mock import patch
import numpy as np
import nibabel as nib
from pydicom.dataset import FileDataset, FileMetaDataset
from pydicom.uid import ExplicitVRLittleEndian, CTImageStorage, generate_uid
from PIL import Image, ImageDraw, ImageFont
from fastapi.testclient import TestClient
from service import app

class PrivateServiceTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.env = patch.dict(os.environ, {"MONAI_SERVICE_TOKEN":"unit-service"})
        self.env.start()
        self.addCleanup(self.env.stop)

    def send(self, path, body, mime):
        return self.client.post("/"+path, content=body, headers={"authorization":"Bearer unit-service", "content-type":mime, "x-study":"abdominal-ct"})

    def test_authentication(self):
        r = self.client.post("/study", content=b"untrusted")
        self.assertEqual(r.status_code,403)

    def test_license_ocr_and_report_privacy(self):
        im=Image.new("RGB",(1200,250),"white")
        font=ImageFont.truetype("DejaVuSans.ttf",30)
        ImageDraw.Draw(im).multiline_text((25,20),"Full name: Example Clinician\nLicensing authority: Test Medical Council\nRegistration number: TEST-1234",fill="black",font=font,spacing=16)
        for mime,fmt in [("image/png","PNG"),("image/jpeg","JPEG"),("application/pdf","PDF")]:
            raw=io.BytesIO();im.save(raw,format=fmt)
            r=self.send("license",raw.getvalue(),mime)
            self.assertEqual(r.status_code,200,r.text)
            self.assertEqual(r.json()["fields"],{"fullName":"Example Clinician","authority":"Test Medical Council","registration":"TEST-1234"})
            report=self.send("study",raw.getvalue(),mime)
            self.assertEqual(report.status_code,200,report.text)
            self.assertNotIn("Clinician",report.text)
        raw=io.BytesIO();im=Image.new("RGB",(800,80),"white")
        ImageDraw.Draw(im).text((5,8),"Patient name: Synthetic Person",font=font,fill="black")
        im.save(raw,format="PNG")
        self.assertEqual(self.send("study",raw.getvalue(),"image/png").status_code,422)

    def test_dicom_geometry_and_identifiers(self):
        from volumes import dicom_volume
        series,frame=generate_uid(),generate_uid()
        def slices(private):
            raw=io.BytesIO()
            with zipfile.ZipFile(raw,"w") as z:
                for i in [2,0,1]:
                    meta=FileMetaDataset()
                    meta.TransferSyntaxUID=ExplicitVRLittleEndian;meta.MediaStorageSOPClassUID=CTImageStorage
                    meta.MediaStorageSOPInstanceUID=generate_uid()
                    ds=FileDataset("",{},file_meta=meta,preamble=bytes(128))
                    ds.SOPClassUID=CTImageStorage;ds.SOPInstanceUID=meta.MediaStorageSOPInstanceUID
                    ds.SeriesInstanceUID=series;ds.FrameOfReferenceUID=frame
                    ds.Modality="CT";ds.PatientIdentityRemoved="YES";ds.BurnedInAnnotation="NO"
                    if private:ds.PatientName="SYNTHETIC^FIXTURE"
                    ds.ImageOrientationPatient=[1,0,0,0,1,0];ds.ImagePositionPatient=[0,0,i*2];ds.PixelSpacing=[1,1]
                    ds.Rows=8;ds.Columns=6;ds.SamplesPerPixel=1;ds.PhotometricInterpretation="MONOCHROME2"
                    ds.BitsAllocated=16;ds.BitsStored=16;ds.HighBit=15;ds.PixelRepresentation=1
                    ds.RescaleSlope=1;ds.RescaleIntercept=0;ds.PixelData=np.full((8,6),i,dtype=np.int16).tobytes()
                    file=io.BytesIO();ds.save_as(file,enforce_file_format=True);z.writestr(str(i)+".dcm",file.getvalue())
            return raw.getvalue()
        im=dicom_volume(slices(False))
        self.assertEqual(im.shape,(8,6,3));self.assertEqual(tuple(im.get_fdata()[0,0,:]),(0.,1.,2.))
        self.assertAlmostEqual(abs(np.linalg.det(im.affine[:3,:3])),2.)
        self.assertEqual(self.send("study",slices(True),"application/zip").status_code,422)

    def test_real_pinned_bundle_on_synthetic_ct(self):
        if not os.environ.get("MONAI_BUNDLE_DIR"):self.skipTest("Pinned bundle directory required")
        image=nib.Nifti1Image(np.zeros((24,24,24),np.int16),np.diag([1.5,1.5,2,1]))
        image.header.set_xyzt_units("mm")
        r=self.send("study",image.to_bytes(),"application/nifti")
        self.assertEqual(r.status_code,200,r.text)
        self.assertEqual(r.json()["bundle"],"spleen_ct_segmentation")
        self.assertGreaterEqual(r.json()["volumeMl"],0)
        image.header["descrip"]="SYNTHETIC private header"
        self.assertEqual(self.send("study",image.to_bytes(),"application/nifti").status_code,422)
