create table if not exists rounds (
  owner text not null,
  id text not null,
  body text not null,
  updated_at timestamptz not null,
  primary key (owner, id)
);
create table if not exists holes (
  owner text not null,
  round_id text not null,
  hole integer not null,
  scores text not null,
  marks text not null,
  updated_at timestamptz not null,
  primary key (owner, round_id, hole)
);
create table if not exists blobs (
  owner text not null,
  kind text not null,
  body text not null,
  updated_at timestamptz not null,
  primary key (owner, kind)
);
