-- The earlier case that this one replaces, when a recall notice changed or grew. A replaced case is history, not a current recall.
alter table cases add column reopens integer references cases(id);
create unique index cases_reopens on cases (reopens);
-- What changed since that case, as JSON: { reason, list, more }.
alter table cases add column changes text;
-- The case a finding was taken over from, or this case when the changed notice dropped the delivery. Null once the agents have decided it here.
alter table findings add column kept_from integer;
-- When a page was last read, so that pages we already have are read again in turn.
alter table notices add column read_at text;
