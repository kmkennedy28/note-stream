begin;

-- AssemblyAI uses a dedicated claim RPC and calls the shared completion function.
drop function public.enqueue_material_conversion(uuid, text);
drop function public.claim_material_conversion();

-- Keep historical records for existing deployments while blocking new legacy jobs.
alter table public.material_conversions
  add constraint material_conversions_transcription_only
    check (action = 'transcribe' and audio_path is null) not valid;
alter policy owner_read on public.material_conversions
  using (owner_id = auth.uid() and action = 'transcribe');
revoke select (audio_path) on public.material_conversions from authenticated;
drop policy owner_narration_read on storage.objects;

commit;
