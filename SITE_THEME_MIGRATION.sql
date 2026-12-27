-- Incremental migration: Admin-managed site theme & custom background (Storage bucket + settings)
-- Run ONCE in Supabase > SQL Editor after ADMIN_OPERATIONS_MIGRATION.sql.
-- Browser users can only READ site_settings and public background images.
-- All writes and image uploads happen strictly through the Cloudflare Worker using service_role.

create table if not exists public.site_settings (
  id text primary key default 'default' check (id = 'default'),
  default_theme text not null default 'dark' check (default_theme in ('dark', 'light')),
  background_type text not null default 'default' check (background_type in ('default', 'color', 'image')),
  background_color text check (background_color is null or background_color ~ '^#[0-9a-fA-F]{6}$'),
  background_image_url text check (background_image_url is null or char_length(trim(background_image_url)) <= 500),
  background_overlay numeric(3,2) not null default 0.55 check (background_overlay >= 0 and background_overlay <= 0.90),
  snow_enabled boolean not null default true,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.site_settings (id)
values ('default')
on conflict (id) do nothing;

alter table public.site_settings enable row level security;

grant select on public.site_settings to anon, authenticated;

drop policy if exists "site_settings_public_read" on public.site_settings;
create policy "site_settings_public_read"
  on public.site_settings
  for select
  to anon, authenticated
  using (true);

-- Intentionally NO insert/update/delete policies for anon/authenticated on site_settings.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'site-backgrounds',
  'site-backgrounds',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "site_backgrounds_public_read" on storage.objects;
create policy "site_backgrounds_public_read"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'site-backgrounds');

-- Intentionally NO browser insert/update/delete policies on storage.objects for site-backgrounds.
