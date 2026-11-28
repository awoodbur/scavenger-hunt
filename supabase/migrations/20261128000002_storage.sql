-- Public-read bucket for puzzle images. Object names are `<owner uid>/<random uuid>.<ext>`,
-- so URLs are unguessable and there is no listing policy for anon.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('puzzle-images', 'puzzle-images', true, 5242880,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy puzzle_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'puzzle-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy puzzle_images_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'puzzle-images' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy puzzle_images_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'puzzle-images' and (storage.foldername(name))[1] = (select auth.uid())::text);
