-- Creates a public image-only bucket for tournament cover banners (separate from private vt-receipts).
-- Only authenticated platform admins or registered organizers can upload/update/delete under their own auth.uid() folder.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vt-banners', 'vt-banners', true, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'];

drop policy if exists vt_banners_public_read on storage.objects;
create policy vt_banners_public_read on storage.objects
  for select to public
  using (bucket_id = 'vt-banners');

drop policy if exists vt_banners_manager_insert on storage.objects;
create policy vt_banners_manager_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'vt-banners'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (
      public.is_platform_admin()
      or exists (select 1 from public.organizers o where o.user_id = auth.uid())
    )
  );

drop policy if exists vt_banners_manager_update on storage.objects;
create policy vt_banners_manager_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'vt-banners'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (
      public.is_platform_admin()
      or exists (select 1 from public.organizers o where o.user_id = auth.uid())
    )
  );

drop policy if exists vt_banners_manager_delete on storage.objects;
create policy vt_banners_manager_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'vt-banners'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (
      public.is_platform_admin()
      or exists (select 1 from public.organizers o where o.user_id = auth.uid())
    )
  );

commit;
