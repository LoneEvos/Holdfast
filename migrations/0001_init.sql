create table notices (
  id text primary key, url text not null, title text not null, company text not null default '',
  first_seen text not null default (datetime('now'))
);
create table notice_versions (
  id integer primary key autoincrement, notice_id text not null references notices(id), hash text not null, body text not null,
  fetched_at text not null default (datetime('now')), unique (notice_id, hash)
);
create table cases (
  id integer primary key autoincrement, version_id integer not null unique references notice_versions(id),
  status text not null default 'new' check (status in ('new','open','done','failed')), run_id text, facts text, error text,
  created_at text not null default (datetime('now')), finished_at text
);
create table findings (
  case_id integer not null references cases(id), line_id text not null,
  verdict text not null check (verdict in ('hold','check','no_match')),
  reason text not null, quote text not null default '', ask text not null default '',
  primary key (case_id, line_id)
);
create table trace (
  case_id integer not null references cases(id), key text not null, agent text not null, summary text not null,
  provider text not null default 'code', ms integer not null default 0, attempt integer not null default 1,
  at text not null default (datetime('now')), primary key (case_id, key)
);
create table runs (id integer primary key autoincrement, case_id integer not null references cases(id), at text not null default (datetime('now')));
