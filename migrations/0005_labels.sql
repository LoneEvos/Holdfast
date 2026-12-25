-- The codes staff read on a delivery's label, one per line. One row per delivery, used by every recall. Photos are never kept.
create table labels (
  line_id text primary key, code text not null, how text not null check (how in ('photo','typed')), confirmed integer not null,
  at text not null default (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);
-- One row per photo sent to the AI, for the daily limit. code is what it read, or null.
create table label_reads (
  id integer primary key autoincrement, line_id text not null, code text, provider text, ms integer, at text not null default (datetime('now'))
);
