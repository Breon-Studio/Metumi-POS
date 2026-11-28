-- DuraCoat is the brand customers and staff know; Basco is the manufacturer.
-- The website feed still sends brand "Basco", so the live site is unaffected.
UPDATE "brands" SET "display_name" = 'DuraCoat' WHERE "name" = 'Basco';
