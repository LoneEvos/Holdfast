-- What a person decided about a delivery that is on hold or being checked. The finding itself never changes. The newest row counts.
create table decisions (
  id integer primary key autoincrement, case_id integer not null references cases(id), line_id text not null,
  action text not null check (action in ('released','removed','undone')), reason text not null, role text not null,
  at text not null default (datetime('now'))
);
create index decisions_line on decisions (case_id, line_id);
