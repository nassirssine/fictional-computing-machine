-- Run once on the hospital-assistant-db D1 database before deploying the bilingual admin update.
ALTER TABLE departments ADD COLUMN name_ar TEXT DEFAULT '';
ALTER TABLE departments ADD COLUMN name_en TEXT DEFAULT '';
ALTER TABLE departments ADD COLUMN floor TEXT DEFAULT '';
ALTER TABLE departments ADD COLUMN description_ar TEXT DEFAULT '';
ALTER TABLE departments ADD COLUMN description_en TEXT DEFAULT '';

ALTER TABLE clinics ADD COLUMN name_ar TEXT DEFAULT '';
ALTER TABLE clinics ADD COLUMN name_en TEXT DEFAULT '';
ALTER TABLE clinics ADD COLUMN route_description_ar TEXT DEFAULT '';
ALTER TABLE clinics ADD COLUMN route_description_en TEXT DEFAULT '';

ALTER TABLE doctors ADD COLUMN name_ar TEXT DEFAULT '';
ALTER TABLE doctors ADD COLUMN name_en TEXT DEFAULT '';
ALTER TABLE doctors ADD COLUMN specialty_ar TEXT DEFAULT '';
ALTER TABLE doctors ADD COLUMN specialty_en TEXT DEFAULT '';

ALTER TABLE qr_locations ADD COLUMN label_ar TEXT DEFAULT '';
ALTER TABLE qr_locations ADD COLUMN label_en TEXT DEFAULT '';
ALTER TABLE qr_locations ADD COLUMN description_ar TEXT DEFAULT '';
ALTER TABLE qr_locations ADD COLUMN description_en TEXT DEFAULT '';

-- Preserve existing Arabic-only records in the new bilingual fields.
UPDATE departments SET name_ar=name, description_ar=description WHERE name_ar='' OR name_ar IS NULL;
UPDATE clinics SET name_ar=name, route_description_ar=route_description WHERE name_ar='' OR name_ar IS NULL;
UPDATE doctors SET name_ar=name, specialty_ar=specialty WHERE name_ar='' OR name_ar IS NULL;
UPDATE qr_locations SET label_ar=label, description_ar=description WHERE label_ar='' OR label_ar IS NULL;
