-- Store a separate bilingual wayfinding description for every clinic number.
ALTER TABLE clinics ADD COLUMN clinic_number_routes TEXT DEFAULT '[]';
