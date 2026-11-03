ALTER TABLE requests DROP CONSTRAINT requests_status_check;
ALTER TABLE requests ADD CONSTRAINT requests_status_check CHECK (status IN ('awaiting_approval','monitoring','selected','submitted','downloading','validating','importing','available','needs_attention','cancelled','rejected'));

WITH changed AS (
    UPDATE requests r SET status='selected',reason='download_submission_queued',updated_at=now()
    WHERE r.status='submitted' AND EXISTS (
        SELECT 1 FROM acquisitions a JOIN download_submissions s ON s.acquisition_id=a.id
        WHERE a.request_id=r.id AND a.status='pending_submission'
    ) RETURNING r.id
)
INSERT INTO request_history(request_id,status,reason)
SELECT id,'selected','download_submission_queued' FROM changed;
