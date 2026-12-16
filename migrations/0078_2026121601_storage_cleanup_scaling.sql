-- migration: 2026121601_storage_cleanup_scaling
-- Equality lookups cover the forward- and backslash spellings in imported data.
-- Hash indexes keep long paths out of B-tree keys. PostgreSQL rechecks equality.
CREATE INDEX IF NOT EXISTS idx_cleanup_plate_reads_image_path
    ON public.plate_reads USING hash (REPLACE(image_path, E'\\', '/'));
CREATE INDEX IF NOT EXISTS idx_cleanup_plate_reads_thumbnail_path
    ON public.plate_reads USING hash (REPLACE(thumbnail_path, E'\\', '/'));
CREATE INDEX IF NOT EXISTS idx_cleanup_plate_reads_vehicle_image_path
    ON public.plate_reads USING hash (REPLACE(vehicle_image_path, E'\\', '/'));
CREATE INDEX IF NOT EXISTS idx_cleanup_vehicle_overview_candidates_frame_path
    ON public.vehicle_overview_candidates USING hash (REPLACE(frame_path, E'\\', '/'));
CREATE INDEX IF NOT EXISTS idx_cleanup_vehicle_image_assets_storage_path
    ON public.vehicle_image_assets USING hash (REPLACE(storage_path, E'\\', '/'));
CREATE INDEX IF NOT EXISTS idx_cleanup_vehicle_image_derivatives_storage_path
    ON public.vehicle_image_derivatives USING hash (REPLACE(storage_path, E'\\', '/'));
CREATE INDEX IF NOT EXISTS idx_cleanup_camera_input_passages_scene_image_path
    ON public.camera_input_passages USING hash (REPLACE(scene_image_path, E'\\', '/'));
CREATE INDEX IF NOT EXISTS idx_cleanup_camera_input_passages_scene_thumbnail_path
    ON public.camera_input_passages USING hash (REPLACE(scene_thumbnail_path, E'\\', '/'));
CREATE INDEX IF NOT EXISTS idx_cleanup_derived_cursor
    ON public.storage_reconciliation_items (run_id, id)
    WHERE finding_type = 'orphan-file' AND relative_path LIKE 'derived/%';
CREATE INDEX IF NOT EXISTS idx_cleanup_derived_oldest
    ON public.storage_reconciliation_items (run_id, modified_at, id)
    WHERE finding_type = 'orphan-file' AND relative_path LIKE 'derived/%';
CREATE INDEX IF NOT EXISTS idx_cleanup_active_manual
    ON public.maintenance_runs (id) WHERE job_name = 'storage-cleanup'
    AND mode = 'execute' AND trigger_type = 'manual' AND status IN ('queued','running');

-- Preserve progress for an inventory already running during an upgrade.
UPDATE public.storage_reconciliation_runs scan
SET (orphan_files, orphan_bytes, missing_reference_paths) = (
    SELECT COUNT(*) FILTER (WHERE finding_type = 'orphan-file'),
           COALESCE(SUM(size_bytes) FILTER (WHERE finding_type = 'orphan-file'), 0),
           COUNT(*) FILTER (WHERE finding_type = 'missing-reference')
    FROM public.storage_reconciliation_items WHERE run_id = scan.id
)
WHERE scan.status = 'running';

INSERT INTO public.schema_migrations(version,description) VALUES
 ('2026121601_storage_cleanup_scaling','Index normalized storage references and bounded derived cleanup batches.');
