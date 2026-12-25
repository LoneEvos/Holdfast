alter table notices add column source text not null default 'FDA announcement';
create table sources (name text primary key, checked_at text not null, ok_at text, error text);
insert into sources (name, checked_at, ok_at) select 'FDA announcement', max(fetched_at), max(fetched_at) from notice_versions having count(*) > 0;
