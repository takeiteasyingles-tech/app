-- Applicants under 18 name a legal guardian on the course home's founder form (spec 05, founder waitlist).
-- The guardian also receives the invitation e-mail.
ALTER TABLE founder_waitlist ADD COLUMN guardian_name TEXT;
ALTER TABLE founder_waitlist ADD COLUMN guardian_email TEXT;
ALTER TABLE founder_waitlist ADD COLUMN guardian_consent_at INTEGER;
