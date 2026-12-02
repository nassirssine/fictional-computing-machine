-- Store the clinic number selected for each doctor, independently of the clinic's list of room numbers.
ALTER TABLE doctors ADD COLUMN doctor_clinic_number TEXT DEFAULT '';
