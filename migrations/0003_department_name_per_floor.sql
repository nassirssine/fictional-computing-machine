-- Allow the same department name on different floors while keeping the legacy UNIQUE(name) column.
-- The public API displays name_ar; name is retained as a unique compatibility key.
UPDATE departments
SET name = COALESCE(name_ar, name) || ' [' || COALESCE(NULLIF(floor, ''), 'طابق غير محدد') || ']';
