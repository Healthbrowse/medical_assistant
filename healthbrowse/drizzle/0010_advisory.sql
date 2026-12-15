CREATE TABLE hb_advisory_hour (
 hour_ist TEXT NOT NULL CHECK(length(hour_ist)=13),
 intent INTEGER NOT NULL CHECK(intent BETWEEN 0 AND 4),
 tone INTEGER NOT NULL CHECK(tone BETWEEN 0 AND 4),
 action INTEGER NOT NULL CHECK(action BETWEEN 0 AND 4),
 clinical INTEGER NOT NULL CHECK(clinical IN (0,1)),
 total INTEGER NOT NULL DEFAULT 1,
 elapsed_ms INTEGER NOT NULL,
 guideline_requests INTEGER NOT NULL,
 PRIMARY KEY(hour_ist,intent,tone,action,clinical)
);
