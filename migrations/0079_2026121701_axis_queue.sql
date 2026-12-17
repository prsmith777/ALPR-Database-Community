-- migration: 2026121701_axis_queue
-- Deleting expired receipts must not scan every passage for every foreign key check.
CREATE INDEX IF NOT EXISTS idx_camera_input_passage_last_event
    ON public.camera_input_passages(last_event_id);
CREATE INDEX IF NOT EXISTS idx_camera_input_open_passages
    ON public.camera_input_passages(last_seen, id)
    WHERE read_id IS NULL AND NOT finalized;
-- Keep the small vehicle key separate so claims need not decompress images
-- for each candidate camera. Existing pending receipts use the JSON fallback.
ALTER TABLE public.camera_input_events ADD COLUMN IF NOT EXISTS queue_car_id VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_camera_input_pending_order
    ON public.camera_input_events(input_id, id) INCLUDE (received_at)
    WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_camera_input_pending_car
    ON public.camera_input_events(input_id, (COALESCE(queue_car_id, payload->>'carId')), id)
    WHERE status = 'pending';
ALTER TABLE public.camera_inputs ADD COLUMN IF NOT EXISTS last_import_delay_ms BIGINT;
INSERT INTO public.schema_migrations(version,description) VALUES
 ('2026121701_axis_queue','Index Axis receipt expiry, vehicle ordering and open passages. Record import delay.');
