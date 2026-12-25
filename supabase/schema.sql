-- Twiggy Genie Database Schema (Supabase Postgres)
-- Follows Supabase RLS and indexing best practices.

-- 1. Restaurants (120 rows, exact IDs R001..R120)
create table if not exists public.restaurants (
  id text primary key,
  name text not null,
  city text not null,
  cuisine text not null,
  description text not null,
  lat double precision not null,
  lng double precision not null,
  rating numeric(2, 1) not null check (rating between 0 and 5),
  open_hours text not null,
  is_open boolean not null default true,
  price_band smallint not null check (price_band between 1 and 4)
);

create index if not exists idx_restaurants_city_open on public.restaurants (city, is_open);
create index if not exists idx_restaurants_cuisine on public.restaurants (cuisine);
create index if not exists idx_restaurants_rating on public.restaurants (rating desc);

-- 2. Dishes (3,000 rows, exact IDs D0001..D3000)
create table if not exists public.dishes (
  id text primary key,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  name text not null,
  veg_type text not null check (veg_type in ('veg', 'egg', 'nonveg')),
  jain_friendly boolean not null default false,
  spice_level smallint not null check (spice_level between 0 and 5),
  allergens text[] not null default '{}',
  price integer not null check (price > 0),
  prep_minutes integer not null check (prep_minutes > 0),
  rating numeric(2, 1) not null check (rating between 0 and 5)
);

create index if not exists idx_dishes_restaurant_id on public.dishes (restaurant_id);
create index if not exists idx_dishes_veg_jain_price on public.dishes (veg_type, jain_friendly, price);
create index if not exists idx_dishes_spice_price on public.dishes (spice_level, price);
create index if not exists idx_dishes_allergens_gin on public.dishes using gin (allergens);

-- 3. User Profiles (1 per Supabase Auth user)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  address text not null default 'MG Road, Bengaluru',
  city text not null default 'Bengaluru',
  lat double precision not null default 12.9716,
  lng double precision not null default 77.5946,
  diet text not null default 'veg' check (diet in ('veg', 'nonveg', 'jain')),
  allergens text[] not null default '{}',
  default_budget integer not null default 500 check (default_budget > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. Cart Items (scoped to signed-in user)
create table if not exists public.cart_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  restaurant_id text not null references public.restaurants(id) on delete cascade,
  dish_id text not null references public.dishes(id) on delete cascade,
  quantity integer not null check (quantity > 0 and quantity <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, dish_id)
);

create index if not exists idx_cart_items_user_id on public.cart_items (user_id);

-- 5. Order Confirmations (created by preview_order, required & consumed by place_order)
create table if not exists public.order_confirmations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  cart_snapshot jsonb not null,
  subtotal integer not null check (subtotal >= 0),
  delivery_fee integer not null check (delivery_fee >= 0),
  total integer not null check (total > 0),
  eta_minutes integer not null check (eta_minutes > 0),
  delivery_address text not null,
  requires_extra_confirmation boolean not null default false,
  used boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_order_confirmations_user_expires on public.order_confirmations (user_id, expires_at desc);

-- 6. Orders (scoped to signed-in user, status simulated over time)
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  confirmation_id uuid unique not null references public.order_confirmations(id),
  restaurant_id text references public.restaurants(id),
  items jsonb not null,
  subtotal integer not null check (subtotal >= 0),
  delivery_fee integer not null check (delivery_fee >= 0),
  total integer not null check (total > 0),
  eta_minutes integer not null check (eta_minutes > 0),
  delivery_address text not null,
  status text not null default 'PLACED' check (
    status in ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
  ),
  placed_at timestamptz not null default now(),
  cancelled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_orders_user_created on public.orders (user_id, created_at desc);

-- ============================================================
-- Row-Level Security (RLS)
-- ============================================================

alter table public.restaurants enable row level security;
alter table public.dishes enable row level security;
alter table public.profiles enable row level security;
alter table public.cart_items enable row level security;
alter table public.order_confirmations enable row level security;
alter table public.orders enable row level security;

-- Public catalog read access (restaurants and dishes are read-only for users)
drop policy if exists "restaurants_read_all" on public.restaurants;
create policy "restaurants_read_all"
  on public.restaurants for select
  to anon, authenticated
  using (true);

drop policy if exists "dishes_read_all" on public.dishes;
create policy "dishes_read_all"
  on public.dishes for select
  to anon, authenticated
  using (true);

-- Profiles: each user can only read/insert/update their own profile
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- Cart items: each user can only manage their own cart
drop policy if exists "cart_items_select_own" on public.cart_items;
create policy "cart_items_select_own"
  on public.cart_items for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "cart_items_insert_own" on public.cart_items;
create policy "cart_items_insert_own"
  on public.cart_items for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "cart_items_update_own" on public.cart_items;
create policy "cart_items_update_own"
  on public.cart_items for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "cart_items_delete_own" on public.cart_items;
create policy "cart_items_delete_own"
  on public.cart_items for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- Order confirmations: each user can only access their own confirmations
drop policy if exists "order_confirmations_select_own" on public.order_confirmations;
create policy "order_confirmations_select_own"
  on public.order_confirmations for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "order_confirmations_insert_own" on public.order_confirmations;
create policy "order_confirmations_insert_own"
  on public.order_confirmations for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "order_confirmations_update_own" on public.order_confirmations;
create policy "order_confirmations_update_own"
  on public.order_confirmations for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Orders: each user can only view/create/update their own orders
drop policy if exists "orders_select_own" on public.orders;
create policy "orders_select_own"
  on public.orders for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "orders_insert_own" on public.orders;
create policy "orders_insert_own"
  on public.orders for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "orders_update_own" on public.orders;
create policy "orders_update_own"
  on public.orders for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Explicit grants for Supabase Data API roles
grant usage on schema public to anon, authenticated;
grant select on public.restaurants, public.dishes to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.cart_items to authenticated;
grant select, insert, update on public.order_confirmations to authenticated;
grant select, insert, update on public.orders to authenticated;
