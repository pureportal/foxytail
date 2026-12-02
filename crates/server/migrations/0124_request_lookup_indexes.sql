CREATE INDEX request_history_request ON request_history(request_id, created_at);
CREATE INDEX acquisitions_request ON acquisitions(request_id, submitted_at DESC NULLS LAST, id);
